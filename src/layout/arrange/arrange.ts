// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Boxes, clusters and links in; where each stands out (ADR-0053).
 *
 * Several arrangements are made and the one with the lowest score is kept
 * (`score.ts`). What makes them different is how wide they are, which shape
 * each cluster takes, and which way the links run:
 *
 * - boxes alone stand on a lattice (`lattice.ts`), started from their layers;
 * - clusters stand on shelves (`shelves.ts`), and the boxes that stand free
 *   beside the cluster they talk to most;
 * - clusters that name a band stand in one (`bands.ts`);
 * - clusters that say where they stand, stand there (`placed.ts`);
 * - boxes that stand before or after the rest are rows ahead of it and behind.
 *
 * The best few then have their boxes traded between places over the whole
 * drawing (`refine.ts`), and their gaps opened for the lines that run through
 * them (`runs.ts`). It only ever lays out downwards: a drawing that runs
 * across is one that runs down, seen from the side.
 */
import { alignColumns, levelNeighbours, linesOf } from './align';
import { bandGrids } from './bands';
import { placedGrids } from './placed';
import { boxGrids, copied, gridOf, lay, NO_PAD, sizeOf, tidied, tracksOf, trimmed, type Grid, type Laid, type Sizes } from './grid';
import { latticeOf, type Start } from './lattice';
import { FINISHING, FREE, problemOf, type Problem } from './problem';
import { priceOf, refine, THOROUGH, type Field, type Pool } from './refine';
import { openGaps, runsOf } from './runs';
import { fitCost, scoreOf } from './score';
import { shelfGrids, type Block } from './shelves';
import type { ArrangeInput, ArrangeOptions, Arrangement, Flow, Insets, Score } from './types';

/** The window a drawing fills unless another is asked for. */
const ASPECT = 1.6;
/** How many of the candidates are worked out in full. */
const FINALISTS = 4;
/** Two scores closer than this are as good as each other. */
const EVEN = 0.08;
/** The most a line's name adds to the gap between two layers it runs between. */
const LABEL_ROOM = 40;

/** One candidate, at a glance; `finish` works it out in full. */
interface Candidate { flow: Flow; cost: number; finish(): Arrangement }

export function arrange(input: ArrangeInput, options: ArrangeOptions): Arrangement {
  const flows: Flow[] = options.direction === 'either' ? ['down', 'across'] : [options.direction];
  const candidates = flows.flatMap((flow) => (flow === 'down'
    ? candidatesDown(input, options, flow)
    : candidatesDown(turnedInput(input), { ...options, aspect: 1 / (options.aspect ?? ASPECT) }, flow)));
  if (candidates.length === 0) return { boxes: new Map(), clusters: new Map(), width: 0, height: 0, score: { fit: 0, length: 0, crossings: 0, bends: 0, backward: 0, total: 0 } };
  // Even, a drawing with something ahead of it reads down from there, and any other from left to right.
  const favoured: Flow = input.boxes.some((box) => box.side !== undefined) ? 'down' : 'across';
  const handicap = (flow: Flow) => (flow === favoured ? 1 : 1 + EVEN);
  const finalists = candidates.sort((p, q) => p.cost * handicap(p.flow) - q.cost * handicap(q.flow))
    // Two widths often come to the same shelves; the second would only be worked out again.
    .filter((one, index, all) => index === 0 || one.flow !== all[index - 1].flow || one.cost !== all[index - 1].cost).slice(0, FINALISTS)
    .map((candidate) => ({ laid: candidate.finish(), flow: candidate.flow }));
  return finalists.reduce((best, one) => (one.laid.score.total * handicap(one.flow) < best.laid.score.total * handicap(best.flow) ? one : best)).laid;
}

function candidatesDown(input: ArrangeInput, options: ArrangeOptions, flow: Flow): Candidate[] {
  const problem = problemOf(input, options, flow);
  if (problem.ids.length === 0) return [];
  return framed(insides(FREE, problem), problem).map((grid) => ({
    flow,
    cost: quickCost(grid, problem),
    finish: () => {
      const laid = answered(finished(grid, problem, flow), problem);
      return flow === 'down' ? laid : turnedBack(laid);
    },
  }));
}

function answered({ laid, score }: { laid: Laid; score: Score }, problem: Problem): Arrangement {
  const whole = Math.round;
  return {
    boxes: new Map(problem.ids.map((id, node) => [id, { x: whole(laid.x[node]), y: whole(laid.y[node]) }])),
    clusters: new Map([...laid.clusters].map(([id, rect]) => {
      const [x, y] = [whole(rect.x), whole(rect.y)];
      return [id, { x, y, width: whole(rect.x + rect.width) - x, height: whole(rect.y + rect.height) - y }];
    })),
    width: whole(laid.width), height: whole(laid.height), score,
  };
}

/** The ways the inside of a cluster can stand, or the whole drawing's under `FREE`. */
function insides(cluster: string, problem: Problem): Grid[] {
  const children = (problem.children.get(cluster) ?? []).filter((id) => problem.members.has(id) || problem.children.has(id));
  const boxes = (problem.members.get(cluster) ?? []).filter((node) => problem.sideOf[node] === undefined);
  if (children.length === 0) return boxes.length === 0 ? [] : boxGridsOf(boxes, cluster, problem);
  if (boxes.length === 0 && children.length === 1 && cluster === FREE) return insides(children[0], problem);
  if (children.some((id) => problem.clusters.get(id)?.place !== undefined)) return placedGrids(cluster, problem);
  if (children.some((id) => problem.clusters.get(id)?.band !== undefined)) return bandGrids(cluster, children, problem);
  const blocks: Block[] = children.map((id) => ({
    nodes: problem.members.get(id) ?? [],
    shapes: distinct(insides(id, problem), problem).map((grid) => ({ part: grid, price: insidePrice(grid, problem) })),
  }));
  for (const nodes of looseBlocks(boxes, problem)) {
    blocks.push({ nodes, shapes: distinct(boxGridsOf(nodes, undefined, problem), problem).map((grid) => ({ part: grid, price: insidePrice(grid, problem) })) });
  }
  return shelfGrids(blocks, problem, cluster === FREE ? {} : { cluster });
}

/** Of the shapes with as many rows, the first; a block is asked in no more than this many. */
function distinct(grids: readonly Grid[], problem: Problem): Grid[] {
  const seen = new Set<string>();
  return grids.filter((grid) => {
    const { width, height } = sizeOf(grid, problem.sizes);
    const key = `${width}:${height}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What a cluster's own links cost in this shape, on its own. */
function insidePrice(grid: Grid, problem: Problem): number {
  const inside = new Set(grid.rows.flat().filter((part) => typeof part === 'number'));
  const edges = problem.edges.filter(({ a, b }) => inside.has(a) && inside.has(b));
  return edges.length === 0 ? 0 : priceOf(fieldOf(lay(grid, problem.sizes), { ...problem, edges, pulls: [] }));
}

/**
 * Boxes and nothing else: a lattice for each width worth trying. Where they are
 * the whole drawing, the ones nothing links to stand together behind the rest
 * rather than in the holes between them.
 */
function boxGridsOf(nodes: readonly number[], cluster: string | undefined, problem: Problem): Grid[] {
  const alone = cluster === FREE || (cluster !== undefined && problem.clusterOf.every((one, node) => one === cluster || problem.sideOf[node] !== undefined));
  const gap = { x: problem.gap, y: problem.gap };
  const pad = cluster === undefined ? undefined : problem.clusters.get(cluster)?.padding;
  const frame = { ...(cluster !== undefined && cluster !== FREE ? { cluster } : {}), ...(pad ? { pad } : {}) };
  const starts: Start[] = alone ? ['layered', 'filled'] : ['filled'];
  const talking = linkedNodes(problem);
  const linked = nodes.filter((node) => talking.has(node));
  const apart = alone && linked.length > 0 && linked.length < nodes.length;
  const main = apart ? linked : nodes;
  const tries = columnsToTry(main.length, problem, alone);
  // Its share by its size, or the first few candidates would have all of it and the rest none.
  const looking = (problem.glance * main.length) / problem.ids.length / (tries.length * starts.length);
  return tries.flatMap((columns) => starts.map((start) => {
    const grid = trimmed(gridOf(latticeOf(main, columns, start, problem, looking).rows, gap, apart ? {} : frame));
    if (!apart) return grid;
    const idle = nodes.filter((node) => !talking.has(node));
    const wide = Math.max(grid.colGaps.length + 1, Math.round(squareColumns(idle.length, problem)));
    const rest = gridOf(latticeOf(idle, Math.min(idle.length, wide), 'filled', problem, 0).rows, gap);
    return { ...gridOf([[gridOf([[grid]], gap)], [gridOf([[rest]], gap)]], gap, frame), banded: true };
  }));
}

function linkedNodes(problem: Problem): Set<number> {
  return new Set([...problem.edges.flatMap(({ a, b }) => [a, b]), ...problem.pulls.map(({ node }) => node)]);
}

/** The columns that give this many boxes the shape that is wanted. */
function squareColumns(count: number, problem: Problem): number {
  return Math.sqrt((count * problem.aspect * problem.stepY) / problem.stepX);
}

function columnsToTry(count: number, problem: Problem, alone: boolean): number[] {
  const all = Array.from({ length: count }, (_, index) => index + 1);
  if (problem.innerAsked) {
    // Another flow inside a cluster is one line of boxes along it, or two or three where it would be long.
    const lines = Math.ceil(count / 6);
    return [problem.inner === 'x' ? Math.ceil(count / lines) : lines];
  }
  if (count <= 4) return all;
  const square = squareColumns(count, problem);
  const shares = alone ? [0.6, 0.8, 1, 1.3, 1.7] : [0.55, 0.8, 1.05, 1.4, 2];
  const wanted = shares.map((share) => Math.min(count, Math.max(1, Math.round(square * share))));
  return [...new Set(alone && count <= 7 ? [...wanted, 1, count] : wanted)].sort((p, q) => p - q);
}

/**
 * The boxes that stand free, by the cluster each talks to most, straight or
 * through another free one; those that talk to none are one block, and those
 * with no links another.
 */
function looseBlocks(boxes: readonly number[], problem: Problem): number[][] {
  if (boxes.length === 0) return [];
  const free = new Set(boxes);
  const near = new Map<number, string>();
  for (let hop = 0; hop < 3; hop += 1) {
    const found = new Map<number, string>();
    for (const node of boxes) {
      if (near.has(node)) continue;
      const weights = new Map<string, number>();
      for (const { a, b, weight } of problem.edges) {
        if (a !== node && b !== node) continue;
        const other = a === node ? b : a;
        const cluster = free.has(other) ? near.get(other) : problem.clusterOf[other];
        if (cluster !== undefined) weights.set(cluster, (weights.get(cluster) ?? 0) + weight);
      }
      const most = [...weights].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0];
      if (most) found.set(node, most[0]);
    }
    found.forEach((cluster, node) => near.set(node, cluster));
  }
  const linked = linkedNodes(problem);
  const blocks = new Map<string, number[]>();
  for (const node of boxes) {
    const cluster = near.get(node);
    const key = cluster !== undefined ? `near:${cluster}` : linked.has(node) ? 'linked' : 'alone';
    blocks.set(key, [...(blocks.get(key) ?? []), node]);
  }
  return [...blocks.values()];
}

/** The drawing with the rows that stand before it and after it. */
function framed(mains: readonly Grid[], problem: Problem): Grid[] {
  const before = problem.sideOf.flatMap((side, node) => (side === 'before' ? [node] : []));
  const after = problem.sideOf.flatMap((side, node) => (side === 'after' ? [node] : []));
  if (before.length + after.length === 0) return [...mains];
  const all = mains.length > 0 ? mains : [undefined];
  return all.map((main) => {
    if (main) alignColumns(linesOf(main), problem.sizes);
    const laid = main && lay(main, problem.sizes);
    const row = (nodes: readonly number[]) => (nodes.length === 0 ? [] : [[sideGrid(nodes, main, laid, problem)]]);
    return gridOf([...row(before), ...(main ? [[main]] : []), ...row(after)], { x: problem.gap, y: problem.gap });
  });
}

/**
 * Boxes in a row ahead of the drawing or behind it, or in as many rows as it
 * takes to stand over it. On the drawing's own columns where it has enough of
 * them, from the one that puts them nearest what they talk to.
 */
function sideGrid(nodes: readonly number[], main: Grid | undefined, laid: Laid | undefined, problem: Problem): Grid {
  const { sizes, gap } = problem;
  const wide = Math.max(...nodes.map((node) => sizes.width[node])) + gap;
  // What was placed has columns of its own in every part, and none that run through it.
  const lefts = main && !main.placed ? alignColumns(linesOf(main), sizes).map((start) => start + main.pad.left) : [];
  const steps = lefts.slice(1).map((left, index) => left - lefts[index]);
  const onColumns = steps.every((step) => step >= wide) && lefts.length > 0;
  const room = onColumns ? lefts.length : Math.floor(((laid?.width ?? 0) + gap) / wide);
  const least = Math.ceil(Math.sqrt(nodes.length * problem.aspect));
  const columns = Math.min(nodes.length, Math.max(room, least));
  const wanted = new Map(nodes.map((node) => [node, middleOver(node, laid, problem)]));
  const order = [...nodes].sort((p, q) => (wanted.get(p) ?? 0) - (wanted.get(q) ?? 0) || p - q);
  // Full rows, each in the order of what its boxes talk to.
  const lines = Math.ceil(order.length / columns);
  const rows = Array.from({ length: lines }, (_, line) => order.filter((__, index) => index % lines === line));
  const grid = gridOf(rows, { x: gap, y: gap });
  if (!laid) return grid;
  const middle = order.reduce((sum, node) => sum + (wanted.get(node) ?? 0), 0) / order.length;
  if (lefts.length === 0) {
    const { width } = sizeOf(grid, sizes);
    return { ...grid, pad: { ...NO_PAD, left: Math.max(0, Math.min(middle - width / 2, laid.width - width)) } };
  }
  if (!onColumns || columns > lefts.length) {
    const spare = Math.max(0, laid.width - sizeOf(grid, sizes).width);
    return { ...grid, pad: { ...NO_PAD, left: Math.min(lefts[0], spare) } };
  }
  const over = (start: number) => Math.abs((lefts[start] + lefts[start + columns - 1] + wide - gap) / 2 - middle);
  let startsAt = 0;
  for (let start = 1; start + columns <= lefts.length; start += 1) if (over(start) < over(startsAt) - 1) startsAt = start;
  return onDrawing({ ...grid, startsAt }, lefts, sizes);
}

/** A row outside the drawing put on its columns. */
function onDrawing(grid: Grid, lefts: readonly number[], sizes: Sizes): Grid {
  const from = grid.startsAt ?? 0;
  const { widths } = tracksOf(grid, sizes);
  return {
    ...grid,
    pad: { ...NO_PAD, left: lefts[from] ?? 0 },
    colGaps: grid.colGaps.map((gap, index) => (lefts[from + index + 1] ?? lefts[from + index] + widths[index] + gap) - lefts[from + index] - widths[index]),
  };
}

/** The gaps of every line of columns brought to one, the rows outside put on them again, and the rows beside each other levelled. */
function lineUp(grid: Grid, problem: Problem): void {
  const { sizes } = problem;
  levelNeighbours(grid, sizes);
  const main = [grid, ...grid.rows.flat()].find((part): part is Grid => typeof part === 'object' && (part.banded === true || part.cluster !== undefined));
  if (!main) return;
  const lines = linesOf(main);
  // What runs between two boxes of a row outside wants its room too, so they are part of the lines that are brought to one.
  const beside = grid === main ? [] : grid.rows.flat().filter((part): part is Grid => typeof part === 'object' && part.startsAt !== undefined);
  const starts = alignColumns([...lines, ...beside.map((side) => ({ stretches: [{ grid: side }], from: side.startsAt ?? 0 }))], sizes);
  for (const side of beside) side.pad = { ...side.pad, left: main.pad.left + starts[side.startsAt ?? 0] };
}

function middleOver(node: number, main: Laid | undefined, problem: Problem): number {
  let [sum, weight] = [0, 0];
  for (const edge of problem.edges) {
    if (edge.a !== node && edge.b !== node) continue;
    const other = edge.a === node ? edge.b : edge.a;
    if (!main || problem.sideOf[other] !== undefined) continue;
    sum += (main.x[other] + problem.sizes.width[other] / 2) * edge.weight;
    weight += edge.weight;
  }
  return weight > 0 ? sum / weight : (main?.width ?? 0) / 2;
}

/** Everything on the drawing as `refine` reads it. */
function fieldOf(laid: Laid, problem: Problem): Field {
  const { width, height } = problem.sizes;
  const edges = problem.edges;
  return {
    x: laid.x.map((x, node) => x + width[node] / 2),
    y: laid.y.map((y, node) => y + height[node] / 2),
    width, height, edges,
    pulls: problem.pulls.map(({ node, edge, weight }) => {
      const axis = edge === 'left' || edge === 'right' ? 'x' as const : 'y' as const;
      return { node, axis, at: edge === 'right' ? laid.width : edge === 'bottom' ? laid.height : 0, weight };
    }),
    flowOf: (index) => {
      const { a, b } = edges[index];
      return problem.inner === 'x' && problem.clusterOf[a] !== undefined && problem.clusterOf[a] === problem.clusterOf[b] ? 'x' : 'y';
    },
    insist: problem.insist, stepX: problem.stepX, stepY: problem.stepY,
  };
}

function quickCost(grid: Grid, problem: Problem): number {
  const laid = lay(grid, problem.sizes);
  return priceOf(fieldOf(laid, problem)) + fitCost(laid.width, laid.height, problem);
}

/** One candidate worked out: boxes traded over the whole drawing, gaps opened, and its score. */
function finished(candidate: Grid, problem: Problem, flow: Flow): { laid: Laid; score: Score } {
  const { sizes, links } = problem;
  const step = { x: problem.stepX, y: problem.stepY };
  // Its own copy: one cluster in one shape is part of several candidates.
  const grid = copied(candidate);
  const at = lay(grid, sizes);
  const field = fieldOf(at, problem);
  const grids = boxGrids(grid);
  const pools = grids.map((one) => poolOf(one, at));
  refine(field, pools, { left: FINISHING }, THOROUGH);
  grids.forEach((one, index) => {
    const columns = one.colGaps.length + 1;
    one.rows = one.rows.map((_, row) => Array.from({ length: columns }, (__, col) => {
      const node = pools[index].held[row * columns + col];
      return node >= 0 ? node : undefined;
    }));
  });
  const closed = tidied(grid);
  if (flow === 'across') roomForNames(closed, problem);
  const first = lay(closed, sizes);
  openGaps(first, runsOf(first, sizes, links, step).runs);
  lineUp(closed, problem);
  const laid = lay(closed, sizes);
  return { laid, score: scoreOf(laid, runsOf(laid, sizes, links, step), problem) };
}

function poolOf(grid: Grid, laid: Laid): Pool {
  const cells = laid.cells.get(grid);
  const pool: Pool = { x: [], y: [], held: [] };
  if (!cells) return pool;
  grid.rows.forEach((row, line) => cells.x.forEach((left, col) => {
    pool.x.push(left + cells.widths[col] / 2);
    pool.y.push(cells.y[line] + cells.heights[line] / 2);
    const part = row[col];
    pool.held.push(typeof part === 'number' ? part : -1);
  }));
  return pool;
}

/**
 * A drawing that runs across has its lines' names on the short stretch between
 * two layers: a little room there, for a name that has some of it to fill. The
 * layers are rows here, since every drawing is laid out downwards.
 */
function roomForNames(grid: Grid, problem: Problem): void {
  for (const one of boxGrids(grid)) {
    const rowOf = new Map(one.rows.flatMap((row, index) => row.flatMap((part) => (typeof part === 'number' ? [[part, index] as const] : []))));
    const longest = new Map<number, number>();
    for (const { a, b, label } of problem.links) {
      const [p, q] = [rowOf.get(a), rowOf.get(b)];
      if (label === 0 || p === undefined || q === undefined || Math.abs(p - q) !== 1) continue;
      longest.set(Math.min(p, q), Math.max(longest.get(Math.min(p, q)) ?? 0, label));
    }
    longest.forEach((label, gap) => { one.rowGaps[gap] += Math.min(LABEL_ROOM, Math.max(0, label + 24 - one.rowGaps[gap])); });
  }
}

const turnedPad = ({ top, right, bottom, left }: Insets): Insets => ({ top: left, right: bottom, bottom: right, left: top });
const TURNED_EDGE = { left: 'top', top: 'left', right: 'bottom', bottom: 'right' } as const;

function turnedInput(input: ArrangeInput): ArrangeInput {
  return {
    ...input,
    boxes: input.boxes.map((box) => ({ ...box, width: box.height, height: box.width })),
    clusters: input.clusters?.map((cluster) => ({ ...cluster, padding: turnedPad(cluster.padding) })),
    anchors: input.anchors?.map((anchor) => ({ ...anchor, edge: TURNED_EDGE[anchor.edge] })),
  };
}

function turnedBack(laid: Arrangement): Arrangement {
  return {
    boxes: new Map([...laid.boxes].map(([id, { x, y }]) => [id, { x: y, y: x }])),
    clusters: new Map([...laid.clusters].map(([id, { x, y, width, height }]) => [id, { x: y, y: x, width: height, height: width }])),
    width: laid.height, height: laid.width, score: laid.score,
  };
}
