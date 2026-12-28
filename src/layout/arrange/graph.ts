// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The links as numbers: which box stands after which, once the loops are cut.
 */

/** One link between two nodes, by index; parallel links are one, with their weights together. */
export interface Edge {
  a: number;
  b: number;
  weight: number;
  /** How much more runs from `a` to `b` than back: 0 is no direction at all. */
  flow: number;
}

/** Every link once per pair, the lower index first, in the order of the indices. */
export function joinParallel(edges: readonly Edge[]): Edge[] {
  const held = new Map<string, Edge>();
  for (const { a, b, weight, flow } of edges) {
    if (a === b) continue;
    const [low, high] = a < b ? [a, b] : [b, a];
    const key = `${low}:${high}`;
    const one = held.get(key) ?? { a: low, b: high, weight: 0, flow: 0 };
    one.weight += weight;
    one.flow += a < b ? flow : -flow;
    held.set(key, one);
  }
  return [...held.values()].sort((p, q) => p.a - q.a || p.b - q.b);
}

/**
 * The layer each node stands in, first layer 0, among `nodes` only.
 *
 * A loop is cut where a walk from the nodes nothing leads to, then in order of
 * index, comes back on itself. Then the longest path gives each its earliest
 * layer, and a node is let down towards what it leads to, so a source does not
 * stand five layers above the one thing it talks to.
 */
export function layersOf(nodes: readonly number[], edges: readonly Edge[]): Map<number, number> {
  const inside = new Set(nodes);
  const out = new Map<number, number[]>(nodes.map((node) => [node, []]));
  const incoming = new Map<number, number>(nodes.map((node) => [node, 0]));
  for (const { a, b, flow } of edges) {
    if (!inside.has(a) || !inside.has(b)) continue;
    const [from, to] = flow < 0 ? [b, a] : [a, b];
    out.get(from)?.push(to);
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
  }
  const balance = (node: number) => (out.get(node)?.length ?? 0) - (incoming.get(node) ?? 0);
  const order = [...nodes].sort((p, q) =>
    Number(incoming.get(p) !== 0) - Number(incoming.get(q) !== 0) || balance(q) - balance(p) || p - q);
  const { sorted, forward } = cutLoops(order, out);
  const layer = new Map<number, number>(nodes.map((node) => [node, 0]));
  const at = (node: number) => layer.get(node) ?? 0;
  for (const node of sorted) {
    for (const next of forward.get(node) ?? []) layer.set(next, Math.max(at(next), at(node) + 1));
  }
  const into = new Map<number, number>();
  for (const targets of forward.values()) for (const target of targets) into.set(target, (into.get(target) ?? 0) + 1);
  for (const node of [...sorted].reverse()) {
    const targets = forward.get(node) ?? [];
    // Only where more leads out of it than into it, or it would leave what it follows.
    if (targets.length === 0 || targets.length <= (into.get(node) ?? 0)) continue;
    layer.set(node, Math.max(at(node), Math.min(...targets.map(at)) - 1));
  }
  return layer;
}

/** The nodes with every link that comes back on the walk left out, in an order the rest all follow. */
function cutLoops(order: readonly number[], out: ReadonlyMap<number, readonly number[]>): { sorted: number[]; forward: Map<number, number[]> } {
  const state = new Map<number, 'open' | 'done'>();
  const forward = new Map<number, number[]>(order.map((node) => [node, []]));
  const finished: number[] = [];
  for (const root of order) {
    if (state.has(root)) continue;
    const walk: { node: number; next: number }[] = [{ node: root, next: 0 }];
    state.set(root, 'open');
    while (walk.length > 0) {
      const top = walk[walk.length - 1];
      const targets = out.get(top.node) ?? [];
      if (top.next >= targets.length) {
        state.set(top.node, 'done');
        finished.push(top.node);
        walk.pop();
        continue;
      }
      const target = targets[top.next++];
      if (state.get(target) === 'open') continue;
      forward.get(top.node)?.push(target);
      if (!state.has(target)) {
        state.set(target, 'open');
        walk.push({ node: target, next: 0 });
      }
    }
  }
  return { sorted: finished.reverse(), forward };
}
