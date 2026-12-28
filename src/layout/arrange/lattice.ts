// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Boxes on a lattice of so many columns: first in the order of the flow, then
 * traded until the lines are as short and as clear as they get.
 */
import { layersOf, type Edge } from './graph';
import type { Problem } from './problem';
import { GLANCE, priceOf, refine, type Field, type Pool } from './refine';

type Row = (number | undefined)[];

export interface Lattice { rows: Row[]; price: number }

/**
 * `filled`: every row full but the last, which is how a cluster stands.
 * `layered`: a layer to a row, a layer wider than the lattice going on to the
 * next, which is how a drawing that is all flow reads best.
 */
export type Start = 'filled' | 'layered';

/** `looking`: how much of the looking there is to do this one may spend (`Effort`). */
export function latticeOf(nodes: readonly number[], columns: number, start: Start, problem: Problem, looking: number): Lattice {
  const local = new Map(nodes.map((node, index) => [node, index]));
  const edges: Edge[] = [];
  for (const edge of problem.edges) {
    const [a, b] = [local.get(edge.a), local.get(edge.b)];
    if (a !== undefined && b !== undefined) edges.push({ ...edge, a, b });
  }
  const flowsAcross = problem.inner === 'x';
  // A flow across is a flow down seen from the side: as many layers as there are columns.
  const rows = Math.ceil(nodes.length / columns);
  const first = startRows(nodes.length, edges, flowsAcross ? rows : columns, start);
  const placed = flowsAcross ? turned(first) : first;
  const wide = Math.max(columns, ...placed.map((row) => row.length));
  const pool: Pool = { x: [], y: [], held: [] };
  const field: Field = {
    x: new Float64Array(nodes.length), y: new Float64Array(nodes.length),
    width: nodes.map(() => 0.8), height: nodes.map(() => 0.8),
    edges, pulls: problem.pulls.flatMap(({ node, edge, weight }) => {
      const at = local.get(node);
      if (at === undefined) return [];
      const axis = edge === 'left' || edge === 'right' ? 'x' as const : 'y' as const;
      return [{ node: at, axis, at: edge === 'left' || edge === 'top' ? -1 : axis === 'x' ? wide : placed.length, weight }];
    }),
    flowOf: () => problem.inner, insist: problem.insist, stepX: 1, stepY: 1,
  };
  placed.forEach((row, y) => {
    for (let x = 0; x < wide; x += 1) {
      const node = row[x];
      // A filled lattice keeps its one ragged edge at the end; a layered one may trade with its empty places.
      if (node === undefined && start === 'filled' && y < placed.length - 1) continue;
      pool.x.push(x);
      pool.y.push(y);
      pool.held.push(node ?? -1);
      if (node !== undefined) {
        field.x[node] = x;
        field.y[node] = y;
      }
    }
  });
  if (edges.length > 0) refine(unitBoxes(field), [pool], { left: looking }, GLANCE);
  const out: Row[] = placed.map(() => new Array<number | undefined>(wide).fill(undefined));
  pool.held.forEach((node, place) => {
    if (node >= 0) out[pool.y[place]][pool.x[place]] = nodes[node];
  });
  return { rows: out, price: priceOf(unitBoxes(field)) };
}

/** `refine` keeps six pixels clear of a box's edge; on a lattice of ones that is nothing left, so a box says that much more. */
function unitBoxes(field: Field): Field {
  return { ...field, width: Array.from(field.width, (size) => size + 12), height: Array.from(field.height, (size) => size + 12) };
}

/** The rows a lattice starts from, `columns` wide at most. */
function startRows(count: number, edges: readonly Edge[], columns: number, start: Start): Row[] {
  const nodes = Array.from({ length: count }, (_, index) => index);
  const layer = layersOf(nodes, edges);
  const linked = new Set(edges.flatMap(({ a, b }) => [a, b]));
  const partners = new Map<number, number[]>(nodes.map((node) => [node, []]));
  for (const { a, b } of edges) {
    partners.get(a)?.push(b);
    partners.get(b)?.push(a);
  }
  const layers: number[][] = [];
  for (const node of nodes) if (linked.has(node)) (layers[layer.get(node) ?? 0] ??= []).push(node);
  const ordered = orderLayers(layers.filter(Boolean), partners);
  const idle = nodes.filter((node) => !linked.has(node));
  if (start === 'filled') return chunks([...ordered.flat(), ...idle], columns);
  return [...ordered.flatMap((one) => chunks(one, columns)), ...chunks(idle, columns)].map((row) => settle(row, columns));
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

/** Each layer in the order of the middle of what its boxes link to in the others, down and up again. */
function orderLayers(layers: number[][], partners: ReadonlyMap<number, readonly number[]>): number[][] {
  const place = new Map<number, number>();
  const mark = (layer: readonly number[]) => layer.forEach((node, index) => place.set(node, (index + 0.5) / layer.length));
  layers.forEach(mark);
  const settleOne = (index: number) => {
    const middle = (node: number) => {
      const at = (partners.get(node) ?? []).map((other) => place.get(other) ?? 0.5);
      return at.length === 0 ? place.get(node) ?? 0.5 : at.reduce((sum, value) => sum + value, 0) / at.length;
    };
    const wanted = new Map(layers[index].map((node) => [node, middle(node)]));
    layers[index] = [...layers[index]].sort((p, q) => (wanted.get(p) ?? 0) - (wanted.get(q) ?? 0) || p - q);
    mark(layers[index]);
  };
  for (let sweep = 0; sweep < 4; sweep += 1) {
    const order = layers.map((_, index) => (sweep % 2 === 0 ? index : layers.length - 1 - index));
    order.forEach(settleOne);
  }
  return layers;
}

/** A short row in the middle of the lattice, so a drawing narrows round its axis and not against one side. */
function settle(row: readonly number[], columns: number): Row {
  const before = Math.floor((columns - row.length) / 2);
  return [...new Array<undefined>(before).fill(undefined), ...row];
}

function turned(rows: readonly Row[]): Row[] {
  const height = Math.max(0, ...rows.map((row) => row.length));
  return Array.from({ length: height }, (_, y) => Array.from({ length: rows.length }, (_, x) => rows[x]?.[y]));
}
