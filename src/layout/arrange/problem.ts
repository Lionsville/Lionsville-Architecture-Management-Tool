// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What was asked, by index and in one order, whatever order it arrived in: the
 * order a board's members come in is an accident of the file or the server
 * they came from, and the same board has to come out the same.
 */
import { joinParallel, type Edge } from './graph';
import type { Sizes } from './grid';
import type { ArrangeCluster, ArrangeInput, ArrangeOptions, Flow } from './types';

export interface Problem {
  ids: string[];
  sizes: Sizes;
  /** The cluster each box stands in directly. */
  clusterOf: (string | undefined)[];
  sideOf: ('before' | 'after' | undefined)[];
  clusters: Map<string, ArrangeCluster>;
  /** The clusters in each, by id; the ones that stand free under the empty name. */
  children: Map<string, string[]>;
  /** The boxes directly in each, by index; the ones that stand free under the empty name. */
  members: Map<string, number[]>;
  /** Links between two boxes, parallel ones joined; and every one of them apart, for the lanes. */
  edges: Edge[];
  links: { a: number; b: number; label: number }[];
  /** Links that end at something outside. */
  pulls: { node: number; edge: 'left' | 'right' | 'top' | 'bottom'; weight: number }[];
  gap: number;
  aspect: number;
  /** The way the links run inside a cluster: `y` with the rest, which always runs down here. */
  inner: 'x' | 'y';
  /** Whether that was asked for, rather than followed from the rest. */
  innerAsked: boolean;
  /** How much the flow counts: more where a person asked for this direction. */
  insist: number;
  /** One step from box to box: the mean box and a gap. */
  stepX: number;
  stepY: number;
  /** How much looking there is for all the candidates together (`Effort`). */
  glance: number;
}

export const FREE = '';

/**
 * How much looking one way of running the links may do (`Effort`): over all the
 * candidates together, and for each of the few worked out in full. About a tenth
 * of a second on a laptop, which a board of a hundred boxes reaches and a
 * smaller one does not.
 */
const GLANCING = 8_000_000;
export const FINISHING = 6_000_000;

const INSISTED = 1.6;
/** What a step towards something outside weighs beside one between two boxes: near its side is good, and not worth a bent flow. */
const OUTSIDE = 0.5;

const byText = (p: string, q: string) => (p < q ? -1 : p > q ? 1 : 0);

export function problemOf(input: ArrangeInput, options: ArrangeOptions, flow: Flow): Problem {
  const boxes = [...input.boxes].sort((p, q) => byText(p.id, q.id));
  const at = new Map(boxes.map((box, index) => [box.id, index]));
  const clusters = new Map([...(input.clusters ?? [])].sort((p, q) => byText(p.id, q.id)).map((cluster) => [cluster.id, cluster]));
  const known = (id: string | undefined) => (id !== undefined && clusters.has(id) ? id : undefined);
  const under = <T>(entries: readonly (readonly [string, T])[]) => {
    const map = new Map<string, T[]>();
    for (const [key, value] of entries) map.set(key, [...(map.get(key) ?? []), value]);
    return map;
  };
  const anchors = new Map((input.anchors ?? []).map((anchor) => [anchor.id, anchor.edge]));
  const links: Problem['links'] = [];
  const edges: Edge[] = [];
  const pulls: Problem['pulls'] = [];
  for (const link of [...input.links].sort((p, q) => byText(p.id, q.id))) {
    const [a, b] = [at.get(link.source), at.get(link.target)];
    const weight = link.weight ?? 1;
    if (a !== undefined && b !== undefined && a !== b) {
      links.push({ a, b, label: link.label ?? 0 });
      edges.push({ a, b, weight, flow: link.twoWay ? 0 : weight });
    }
    const outside = anchors.get(a === undefined ? link.source : link.target);
    const node = a ?? b;
    if (node !== undefined && (a === undefined || b === undefined) && outside !== undefined) pulls.push({ node, edge: outside, weight: weight * OUTSIDE });
  }
  const mean = (values: number[]) => (values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length);
  const within = options.within ?? flow;
  return {
    ids: boxes.map((box) => box.id),
    sizes: { width: boxes.map((box) => box.width), height: boxes.map((box) => box.height) },
    clusterOf: boxes.map((box) => known(box.cluster)),
    sideOf: boxes.map((box) => (known(box.cluster) === undefined ? box.side : undefined)),
    clusters,
    children: under([...clusters.values()].map((cluster) => [known(cluster.parent) ?? FREE, cluster.id] as const)),
    members: under(boxes.map((box, index) => [known(box.cluster) ?? FREE, index] as const)),
    edges: joinParallel(edges),
    links,
    pulls,
    gap: options.gap,
    aspect: options.aspect ?? 1.6,
    inner: within === flow ? 'y' : 'x',
    innerAsked: options.within !== undefined && options.within !== flow,
    insist: options.direction === 'either' ? 1 : INSISTED,
    stepX: mean(boxes.map((box) => box.width)) + options.gap,
    stepY: mean(boxes.map((box) => box.height)) + options.gap,
    glance: GLANCING,
  };
}
