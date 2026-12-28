// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { useEffect, useRef } from 'react';
import { getNodesBounds, useStoreApi } from '@xyflow/react';
import type { ElementId } from '../../model/types';
import type { ElementNode } from '../nodes/nodeData';
import { entered, left, OneLevelAGesture } from './depths';

/** Where a zoom goes from this board: into a card with a view under it, and out to the view it is under. */
export interface ZoomThroughApi {
  enter(elementId: ElementId): void;
  /** Absent on a view with none above it. The pane's size, for the view above to stand on the card. */
  leave?(pane: { width: number; height: number }): void;
}

/** Shared by every board, since the board a gesture ends on is not the one it began on. */
const gesture = new OneLevelAGesture();

/** The way the last level was gone, for the board it ends on to carry the movement on; taken once. */
let going: 'in' | 'out' | undefined;

/**
 * Listens for a zoom made by hand — a pinch, or the wheel with ⌘ or Ctrl — and goes a
 * depth in or out when it runs past the card or the view it is on (ADR-0053). Fit, a
 * button and a jump to an element zoom as well and go nowhere: only a hand on the
 * canvas says it wants to see more of the thing under it.
 */
export function ZoomThrough({ to }: { to: ZoomThroughApi | undefined }) {
  const flow = useStoreApi();
  const go = useRef(to);
  go.current = to;
  useEffect(() => {
    const root = flow.getState().domNode;
    if (!root) return undefined;
    const board = root.closest<HTMLElement>('.lv-board');
    if (board && going) board.dataset.arrived = going;
    going = undefined;
    let frame = 0;
    const look = (inward: boolean, at: { x: number; y: number }) => {
      const { transform: [x, y, zoom], width, height, nodes } = flow.getState();
      const viewport = { x, y, zoom };
      const pane = { width, height };
      if (!inward) {
        const out = go.current?.leave;
        if (!out || nodes.length === 0 || !left(getNodesBounds(nodes), viewport, pane)) return;
        gesture.go();
        going = 'out';
        out(pane);
        return;
      }
      const cards = (nodes as ElementNode[]).filter((node) => node.data.hasContainerDiagram && node.type !== 'applicationBoundary')
        .map((node) => ({ id: node.id, rect: { x: node.position.x, y: node.position.y, width: node.width ?? 0, height: node.height ?? 0 } }));
      if (!go.current) return;
      const card = entered(cards, viewport, pane, at);
      if (!card) return;
      gesture.go();
      going = 'in';
      go.current?.enter(card.id);
    };
    const zooming = (event: Event, inward: boolean, clientX: number, clientY: number) => {
      if (gesture.spent(event.timeStamp)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const box = root.getBoundingClientRect();
      cancelAnimationFrame(frame);
      // After the canvas has taken the same event.
      frame = requestAnimationFrame(() => look(inward, { x: clientX - box.left, y: clientY - box.top }));
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) zooming(event, event.deltaY < 0, event.clientX, event.clientY);
    };
    let scale = 1;
    const pinch = (event: Event) => {
      const said = event as Event & { scale: number; clientX: number; clientY: number };
      const inward = said.scale > scale;
      scale = event.type === 'gesturestart' ? 1 : said.scale;
      if (event.type === 'gesturechange') zooming(event, inward, said.clientX, said.clientY);
    };
    root.addEventListener('wheel', wheel, { capture: true, passive: false });
    root.addEventListener('gesturestart', pinch, true);
    root.addEventListener('gesturechange', pinch, true);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('wheel', wheel, true);
      root.removeEventListener('gesturestart', pinch, true);
      root.removeEventListener('gesturechange', pinch, true);
    };
  }, [flow]);
  return null;
}
