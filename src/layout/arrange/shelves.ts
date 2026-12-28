// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Blocks of any size set out on shelves: left to right, low ones stacked
 * beside a high one, a new shelf when the row is full. Which order, which
 * shape each block takes and how wide the row is are what is looked for.
 */
import { layersOf, joinParallel, type Edge } from './graph';
import { gridOf, sizeOf, type Grid, type Part } from './grid';
import type { Problem } from './problem';
import { COST } from './refine';
import { fitCost } from './score';

/** A block, in each of the shapes it can take. */
export interface Block { nodes: readonly number[]; shapes: { part: Part; price: number }[] }

/** Past this many blocks one moves a short way only: every place for every block is their number cubed. */
const MOVES_FREELY = 24;
const REACH = 6;
const ROUNDS = 6;

type Measured = { width: number; height: number; price: number }[][];
type Pull = { block: number; edge: 'left' | 'right' | 'top' | 'bottom'; weight: number };

interface Setting { order: number[]; shape: number[] }
interface Shelf { height: number; width: number; stacks: { width: number; height: number; blocks: number[] }[] }

export function shelfGrids(blocks: readonly Block[], problem: Problem, frame: { cluster?: string }): Grid[] {
  const measured: Measured = blocks.map((block) => block.shapes.map(({ part, price }) => ({ ...sizeOf(part, problem.sizes), price })));
  const blockOf = new Map(blocks.flatMap((block, index) => block.nodes.map((node) => [node, index] as const)));
  const edges = joinParallel(problem.edges.flatMap((edge) => {
    const [a, b] = [blockOf.get(edge.a), blockOf.get(edge.b)];
    return a === undefined || b === undefined ? [] : [{ ...edge, a, b }];
  }));
  const pulls: Pull[] = problem.pulls.flatMap(({ node, edge, weight }) => {
    const block = blockOf.get(node);
    return block === undefined ? [] : [{ block, edge, weight }];
  });
  const layer = layersOf(blocks.map((_, index) => index), edges);
  const order = blocks.map((_, index) => index).sort((p, q) => (layer.get(p) ?? 0) - (layer.get(q) ?? 0) || p - q);
  const smallest = blocks.map((_, index) => leastArea(measured[index]));
  const area = measured.reduce((sum, shapes, index) => sum + (shapes[smallest[index]].width + problem.gap) * (shapes[smallest[index]].height + problem.gap), 0);
  const ideal = Math.sqrt(area * problem.aspect);
  const widest = Math.max(...measured.map((shapes) => Math.min(...shapes.map((shape) => shape.width))));
  const pad = frame.cluster === undefined ? undefined : problem.clusters.get(frame.cluster)?.padding;
  return [0.65, 0.85, 1.05, 1.3, 1.7, 2.4].map((share) => {
    const width = Math.max(widest, ideal * share);
    const setting = settled({ order, shape: smallest }, width, measured, edges, pulls, problem);
    const shelves = shelve(setting, width, measured, problem.gap);
    const gap = { x: problem.gap, y: problem.gap };
    const partOf = (block: number) => blocks[block].shapes[setting.shape[block]].part;
    const rows = shelves.map((shelf) => [gridOf([shelf.stacks.map((stack) => gridOf(stack.blocks.map((block) => [partOf(block)]), gap))], gap)]);
    return gridOf(rows, gap, { ...(frame.cluster !== undefined ? { cluster: frame.cluster } : {}), ...(pad ? { pad } : {}) });
  });
}

function leastArea(shapes: Measured[number]): number {
  let best = 0;
  shapes.forEach((shape, index) => {
    const cost = (one: Measured[number][number]) => one.width * one.height * (1 + 0.02 * one.price);
    if (cost(shape) < cost(shapes[best])) best = index;
  });
  return best;
}

function settled(from: Setting, width: number, measured: Measured, edges: readonly Edge[], pulls: readonly Pull[], problem: Problem): Setting {
  let best = from;
  let least = priceOf(best, width, measured, edges, pulls, problem);
  const offer = (setting: Setting) => {
    const cost = priceOf(setting, width, measured, edges, pulls, problem);
    if (cost >= least - 1e-6) return false;
    least = cost;
    best = setting;
    return true;
  };
  const count = measured.length;
  for (let round = 0; round < ROUNDS; round += 1) {
    let better = false;
    for (let block = 0; block < count; block += 1) {
      for (let shape = 0; shape < measured[block].length; shape += 1) {
        if (shape !== best.shape[block] && offer({ ...best, shape: best.shape.map((one, index) => (index === block ? shape : one)) })) better = true;
      }
      const at = best.order.indexOf(block);
      const reach = count <= MOVES_FREELY ? count : REACH;
      for (let to = Math.max(0, at - reach); to < Math.min(count, at + reach + 1); to += 1) {
        const moved = best.order.filter((one) => one !== block);
        moved.splice(to, 0, block);
        if (to !== best.order.indexOf(block) && offer({ ...best, order: moved })) better = true;
      }
      for (let other = block + 1; other < count && count <= MOVES_FREELY; other += 1) {
        if (offer({ ...best, order: best.order.map((one) => (one === block ? other : one === other ? block : one)) })) better = true;
      }
    }
    if (!better) break;
  }
  return best;
}

function shelve({ order, shape }: Setting, width: number, measured: Measured, gap: number): Shelf[] {
  const shelves: Shelf[] = [];
  for (const block of order) {
    const size = measured[block][shape[block]];
    const shelf = shelves[shelves.length - 1];
    const stack = shelf?.stacks[shelf.stacks.length - 1];
    if (stack && stack.height + gap + size.height <= shelf.height && Math.max(stack.width, size.width) - stack.width + shelf.width <= width) {
      shelf.width += Math.max(0, size.width - stack.width);
      stack.width = Math.max(stack.width, size.width);
      stack.height += gap + size.height;
      stack.blocks.push(block);
    } else if (shelf && shelf.width + gap + size.width <= width) {
      shelf.width += gap + size.width;
      shelf.height = Math.max(shelf.height, size.height);
      shelf.stacks.push({ ...size, blocks: [block] });
    } else shelves.push({ width: size.width, height: size.height, stacks: [{ ...size, blocks: [block] }] });
  }
  return shelves;
}

/** What a setting costs, block to block: how far the links run, which run back, and how large it all is. */
function priceOf(setting: Setting, width: number, measured: Measured, edges: readonly Edge[], pulls: readonly Pull[], problem: Problem): number {
  const { gap, stepX, stepY } = problem;
  const shelves = shelve(setting, width, measured, gap);
  const x = new Array<number>(measured.length);
  const y = new Array<number>(measured.length);
  let top = 0;
  for (const shelf of shelves) {
    let left = 0;
    for (const stack of shelf.stacks) {
      let at = top;
      for (const block of stack.blocks) {
        const size = measured[block][setting.shape[block]];
        x[block] = left + size.width / 2;
        y[block] = at + size.height / 2;
        at += size.height + gap;
      }
      left += stack.width + gap;
    }
    top += shelf.height + gap;
  }
  const full = { width: Math.max(...shelves.map((shelf) => shelf.width)), height: top - gap };
  let cost = fitCost(full.width, full.height, problem);
  setting.shape.forEach((shape, block) => { cost += measured[block][shape].price; });
  for (const { a, b, weight, flow } of edges) {
    const down = y[b] - y[a];
    cost += weight * (Math.abs(x[b] - x[a]) / stepX + Math.abs(down) / stepY);
    if (Math.sign(flow) * down < -stepY / 4) cost += Math.abs(flow) * COST.backward;
  }
  for (const { block, edge, weight } of pulls) {
    const away = { left: x[block] / stepX, right: (full.width - x[block]) / stepX, top: y[block] / stepY, bottom: (full.height - y[block]) / stepY }[edge];
    cost += weight * away;
  }
  return cost;
}
