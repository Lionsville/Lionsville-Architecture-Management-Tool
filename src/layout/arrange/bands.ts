// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Clusters that say which band they stand in: a band to a row, its clusters
 * side by side in it, each a compact grid, and the bands in the order the
 * links run from what stands before them to what stands after.
 */
import { gridOf, lay, type Grid } from './grid';
import { latticeOf } from './lattice';
import type { Problem } from './problem';

/** The room two clusters in one band keep beyond the gap, so each reads as one block. */
const APART = 16;
/** Up to this many bands every order is tried. */
const EVERY_ORDER = 7;

export function bandGrids(parent: string, clusterIds: readonly string[], problem: Problem): Grid[] {
  const bands = new Map<string, string[]>();
  for (const id of clusterIds) {
    if (!problem.members.has(id)) continue;
    const band = problem.clusters.get(id)?.band ?? '';
    bands.set(band, [...(bands.get(band) ?? []), id]);
  }
  const order = orderedBands([...bands.values()], problem);
  const counts = order.map((blocks) => blocks.map((id) => problem.members.get(id)?.length ?? 0));
  const seen = new Set<string>();
  const grids: Grid[] = [];
  const widest = Math.max(...counts.map((band) => band.reduce((sum, count) => sum + count, 0)));
  for (let columns = Math.max(...counts.map((band) => band.length)); columns <= widest; columns += 1) {
    const shape = counts.map((band) => columnsOf(band, columns));
    const key = JSON.stringify(shape);
    if (seen.has(key)) continue;
    seen.add(key);
    grids.push(bandGrid(parent, order, shape, problem));
  }
  return grids;
}

/** How many columns each block takes so the band is as low as this many columns let it be. */
function columnsOf(counts: readonly number[], columns: number): number[] {
  for (let rows = 1; ; rows += 1) {
    const taken = counts.map((count) => Math.ceil(count / rows));
    if (rows >= Math.max(...counts) || taken.reduce((sum, count) => sum + count, 0) <= columns) return taken;
  }
}

function bandGrid(parent: string, order: readonly (readonly string[])[], shape: readonly number[][], problem: Problem): Grid {
  const gap = { x: problem.gap, y: problem.gap };
  const looking = problem.glance / (10 * order.flat().length);
  const rows = order.map((blocks, band) => blocks.map((id, index) => {
    const pad = problem.clusters.get(id)?.padding;
    return gridOf(latticeOf(problem.members.get(id) ?? [], shape[band][index], 'filled', problem, looking).rows, gap, { cluster: id, ...(pad ? { pad } : {}) });
  }));
  const build = (): Grid => ({ banded: true, ...gridOf(rows.map((band) => [gridOf([band], { x: gap.x + APART, y: gap.y })]), { x: gap.x, y: gap.y + APART / 2 }, { cluster: parent, pad: problem.clusters.get(parent)?.padding }) });
  // A block goes over what it talks to in the bands that are already in place, from the widest reading first.
  for (let sweep = 0; sweep < 3; sweep += 1) {
    const laid = lay(build(), problem.sizes);
    rows.forEach((band, index) => {
      const wanted = new Map(band.map((block) => [block, middleWanted(block, laid.x, problem)]));
      rows[index] = [...band].sort((p, q) => (wanted.get(p) ?? 0) - (wanted.get(q) ?? 0) || (p.cluster ?? '').localeCompare(q.cluster ?? '', 'en'));
    });
  }
  return build();
}

/** The middle of what a block's boxes link to outside it; its own where that is nothing. */
function middleWanted(block: Grid, x: Float64Array, problem: Problem): number {
  const own = new Set(problem.members.get(block.cluster ?? '') ?? []);
  let [sum, weight] = [0, 0];
  for (const edge of problem.edges) {
    if (own.has(edge.a) === own.has(edge.b)) continue;
    sum += x[own.has(edge.a) ? edge.b : edge.a] * edge.weight;
    weight += edge.weight;
  }
  if (weight > 0) return sum / weight;
  return [...own].reduce((total, node) => total + x[node], 0) / Math.max(own.size, 1);
}

/**
 * The bands in the order that keeps what talks to each other close and the
 * links running on: from what stands before, through them, to what stands after.
 */
function orderedBands(bands: string[][], problem: Problem): string[][] {
  const at = new Map<string, number>(bands.flatMap((blocks, band) => blocks.map((id) => [id, band] as const)));
  const [first, last] = [bands.length, bands.length + 1];
  const bandOf = (node: number): number | undefined => {
    const side = problem.sideOf[node];
    return side === 'before' ? first : side === 'after' ? last : at.get(problem.clusterOf[node] ?? '');
  };
  const between = new Map<string, { p: number; q: number; weight: number; flow: number }>();
  for (const edge of problem.edges) {
    const [p, q] = [bandOf(edge.a), bandOf(edge.b)];
    if (p === undefined || q === undefined || p === q) continue;
    const [low, high, flow] = p < q ? [p, q, edge.flow] : [q, p, -edge.flow];
    const held = between.get(`${low}:${high}`) ?? { p: low, q: high, weight: 0, flow: 0 };
    between.set(`${low}:${high}`, { ...held, weight: held.weight + edge.weight, flow: held.flow + flow });
  }
  const links = [...between.values()];
  const price = (order: readonly number[]) => {
    const place = new Array<number>(bands.length + 2);
    order.forEach((band, index) => { place[band] = index + 1; });
    place[first] = 0;
    place[last] = bands.length + 1;
    return links.reduce((sum, { p, q, weight, flow }) => {
      const steps = place[q] - place[p];
      const outside = p >= bands.length || q >= bands.length;
      // What stands outside is reached round the bands anyway; which band leads to which is what the order is read for.
      return sum + (outside ? 0.5 : 1) * weight * Math.abs(steps) + (Math.sign(flow) * steps < 0 ? 2 * Math.abs(flow) : 0);
    }, 0);
  };
  return cheapestOrder(bands.length, price).map((band) => bands[band]);
}

function cheapestOrder(count: number, price: (order: readonly number[]) => number): number[] {
  let best = Array.from({ length: count }, (_, index) => index);
  let least = price(best);
  const offer = (order: readonly number[]) => {
    const cost = price(order);
    if (cost < least - 1e-9) {
      least = cost;
      best = [...order];
      return true;
    }
    return false;
  };
  if (count <= EVERY_ORDER) {
    const walk = (done: number[], left: readonly number[]) => {
      if (left.length === 0) offer(done);
      for (const next of left) walk([...done, next], left.filter((one) => one !== next));
    };
    walk([], best);
    return best;
  }
  for (let better = true; better;) {
    better = false;
    for (let from = 0; from < count; from += 1) {
      for (let to = 0; to < count; to += 1) {
        const moved = best.filter((_, index) => index !== from);
        moved.splice(to, 0, best[from]);
        if (offer(moved)) better = true;
      }
    }
  }
  return best;
}
