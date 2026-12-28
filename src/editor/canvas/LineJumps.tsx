// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Where lines hop over one another (ADR-0053). A line cannot know by itself: one place
 * reads where every line on the board runs, and tells each line its own hops. A line is
 * drawn again only when a hop of its own came, went or moved.
 */
import { createContext, useCallback, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useFlowStore, type Edge, type Node } from '../../flow';
import { lineJumps, type LineJump } from '../../layout/lineJumps';
import type { Rect } from '../../model/types';
import type { FloatingEdgeData } from '../edges/FloatingEdge';
import { lineShape } from '../edges/lineShape';

const NONE: readonly LineJump[] = [];

const same = (a: readonly LineJump[], b: readonly LineJump[]) => a.length === b.length
  && a.every((one, i) => one.segment === b[i].segment && one.r === b[i].r && one.at.x === b[i].at.x && one.at.y === b[i].at.y);

class JumpBoard {
  private jumps: ReadonlyMap<string, readonly LineJump[]> = new Map();
  private readonly listeners = new Set<() => void>();

  of(id: string): readonly LineJump[] {
    return this.jumps.get(id) ?? NONE;
  }

  /** The new hops, a line whose own are what they were keeping the list it had. */
  put(next: ReadonlyMap<string, readonly LineJump[]>): void {
    this.jumps = new Map([...next].map(([id, own]) => [id, same(own, this.of(id)) ? this.of(id) : own]));
    for (const told of this.listeners) told();
  }

  readonly subscribe = (told: () => void): (() => void) => {
    this.listeners.add(told);
    return () => { this.listeners.delete(told); };
  };
}

const JumpContext = createContext<JumpBoard>(new JumpBoard());

export function LineJumpsProvider({ children }: { children: ReactNode }) {
  const [board] = useState(() => new JumpBoard());
  return <JumpContext.Provider value={board}>{children}</JumpContext.Provider>;
}

export function useLineJumps(id: string): readonly LineJump[] {
  const board = useContext(JumpContext);
  return useSyncExternalStore(board.subscribe, useCallback(() => board.of(id), [board, id]));
}

const rectOf = (node: Node): Rect => ({
  x: node.position.x, y: node.position.y, width: node.width ?? node.measured?.width ?? 0, height: node.height ?? node.measured?.height ?? 0,
});

/** Every line's hops, off where the cards and the lines are now. */
export function jumpsOn(nodes: readonly Node[], edges: readonly Edge[]): ReadonlyMap<string, readonly LineJump[]> {
  const rects = new Map(nodes.map((node) => [node.id, rectOf(node)]));
  return lineJumps(edges.flatMap((edge) => {
    const source = rects.get(edge.source);
    const target = rects.get(edge.target);
    if (!source || !target) return [];
    const data = edge.data as FloatingEdgeData | undefined;
    return [{ id: edge.id, points: lineShape(data, source, target, data?.waypoints ?? []).corners }];
  }));
}

/** Inside the canvas: reads the board and tells the lines. */
export function LineJumps() {
  const board = useContext(JumpContext);
  const nodes = useFlowStore((state) => state.nodes);
  const edges = useFlowStore((state) => state.edges);
  useLayoutEffect(() => board.put(jumpsOn(nodes, edges)), [board, nodes, edges]);
  return null;
}
