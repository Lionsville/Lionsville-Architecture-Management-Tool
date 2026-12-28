// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { CLEARANCE, MIN_CLEARANCE } from './tuning';

/**
 * Places in a row: each slot as near its wish as the gaps and walls allow.
 *
 * Least squares under "this one at least so far after that one". Where the walls
 * leave too little for the gaps asked, only the gaps of the chain that does not fit
 * are squeezed, evenly, so one tight spot does not crowd the whole board.
 */

export interface Slot {
  /** Where it was found, which is between its walls. */
  at: number;
  wish: number;
  weight: number;
  /** The walls on either hand, and the clearance wanted from each. Infinite where there is none. */
  low: number;
  high: number;
  lowClear: number;
  highClear: number;
  fixed: boolean;
}

/** `after` lies at least `size` past `before`. */
export interface Gap {
  before: number;
  after: number;
  size: number;
}

const ENOUGH_SQUEEZES = 400;
const ENOUGH_SWEEPS = 300;

export function settle(slots: readonly Slot[], gaps: readonly Gap[]): Float64Array {
  const places = Float64Array.from(slots, alone);
  for (const cluster of clusters(slots, gaps)) settleCluster(slots, cluster.members, cluster.gaps, places);
  return places;
}

/** Slots that hold one another up, together: each cluster is settled on its own. One nobody touches is in none. */
function clusters(slots: readonly Slot[], gaps: readonly Gap[]): { members: number[]; gaps: Gap[] }[] {
  const parent = slots.map((_, index) => index);
  const root = (index: number): number => {
    let at = index;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]!]!;
      at = parent[at]!;
    }
    return at;
  };
  // A fixed slot moves for nobody, so it does not tie its neighbours together.
  for (const gap of gaps) {
    if (!slots[gap.before]!.fixed && !slots[gap.after]!.fixed) parent[root(gap.before)] = root(gap.after);
  }
  const found = new Map<number, { members: number[]; gaps: Gap[] }>();
  const of = (index: number) => {
    const key = root(index);
    let cluster = found.get(key);
    if (!cluster) found.set(key, (cluster = { members: [], gaps: [] }));
    return cluster;
  };
  for (const gap of gaps) of(slots[gap.before]!.fixed ? gap.after : gap.before).gaps.push(gap);
  slots.forEach((slot, index) => { if (!slot.fixed) found.get(root(index))?.members.push(index); });
  return [...found.values()];
}

/** Where a slot goes that has nothing beside it: its wish, between its walls. */
function alone(slot: Slot): number {
  if (slot.fixed) return slot.wish;
  const room = slot.high - slot.low;
  const wanted = slot.lowClear + slot.highClear;
  const share = Number.isFinite(room) && wanted > room && wanted > 0 ? Math.max(0, room) / wanted : 1;
  return Math.min(slot.high - slot.highClear * share, Math.max(slot.low + slot.lowClear * share, slot.wish));
}

/**
 * One cluster in its own order: `slots[i]` is the i-th, and every link runs from a
 * lower index to a higher one, which is what lets one walk up and one down see it all.
 */
interface Row {
  slots: Slot[];
  floor: Float64Array;
  ceiling: Float64Array;
  /** The links, and by slot the ones that come into it and leave it. */
  links: Gap[];
  into: number[][];
  out: number[][];
}

function settleCluster(all: readonly Slot[], members: readonly number[], gaps: readonly Gap[], places: Float64Array): void {
  const inner = gaps.filter((gap) => !all[gap.before]!.fixed && !all[gap.after]!.fixed);
  const order = inOrder(members, all, inner);
  const rank = new Map(order.map((index, at) => [index, at]));
  const slots = order.map((index) => all[index]!);
  const row: Row = {
    slots,
    floor: Float64Array.from(slots, (slot) => slot.low + slot.lowClear),
    ceiling: Float64Array.from(slots, (slot) => slot.high - slot.highClear),
    links: [], into: slots.map(() => []), out: slots.map(() => []),
  };
  for (const gap of gaps) {
    const before = rank.get(gap.before);
    const after = rank.get(gap.after);
    // A line that is drawn already is one more wall to those beside it.
    if (before === undefined) row.floor[after!] = Math.max(row.floor[after!]!, all[gap.before]!.wish + gap.size);
    else if (after === undefined) row.ceiling[before] = Math.min(row.ceiling[before]!, all[gap.after]!.wish - gap.size);
    // A gap the order goes against is turned round, never dropped: two lines cross there, and still do not lie on one another.
    else link(row, Math.min(before, after), Math.max(before, after), gap.size);
  }
  squeeze(row);
  const settled = relax(row);
  order.forEach((index, at) => { places[index] = settled[at]!; });
}

function link(row: Row, before: number, after: number, size: number): void {
  row.out[before]!.push(row.links.length);
  row.into[after]!.push(row.links.length);
  row.links.push({ before, after, size });
}

/** An order that keeps every gap's. A ring, which lines that must cross can make, is cut where the fewest gaps are. */
function inOrder(members: readonly number[], slots: readonly Slot[], gaps: readonly Gap[]): number[] {
  const waiting = new Map(members.map((index) => [index, 0]));
  const after = new Map<number, number[]>(members.map((index) => [index, []]));
  for (const gap of gaps) {
    waiting.set(gap.after, waiting.get(gap.after)! + 1);
    after.get(gap.before)!.push(gap.after);
  }
  const byPlace = [...members].sort((a, b) => slots[a]!.at - slots[b]!.at || slots[a]!.wish - slots[b]!.wish || a - b);
  const ready = byPlace.filter((index) => waiting.get(index) === 0);
  const done = new Set<number>();
  let lowest = 0;
  /** The lowest as found keeps the order the walls allow; of those on one track, the one the fewest others hold back. */
  const cut = (): number => {
    while (done.has(byPlace[lowest]!)) lowest++;
    let found = byPlace[lowest]!;
    for (let k = lowest + 1; k < byPlace.length && slots[byPlace[k]!]!.at <= slots[found]!.at + 0.01; k++) {
      const one = byPlace[k]!;
      if (!done.has(one) && waiting.get(one)! < waiting.get(found)!) found = one;
    }
    return found;
  };
  while (done.size < members.length) {
    const index = ready.pop() ?? cut();
    if (done.has(index)) continue;
    done.add(index);
    for (const next of after.get(index)!) {
      const left = waiting.get(next)! - 1;
      waiting.set(next, left);
      if (left === 0 && !done.has(next)) ready.push(next);
    }
  }
  return [...done];
}

/** Shrinks the gaps of every chain between two walls that is longer than the room between them. */
function squeeze(row: Row): void {
  const seen = new Uint8Array(row.slots.length);
  for (let round = 0; round < ENOUGH_SQUEEZES; round++) {
    const limits = extremes(row);
    const excess = (index: number) => limits.least[index]! - limits.most[index]!;
    const over: number[] = [];
    for (let index = 0; index < row.slots.length; index++) if (excess(index) > 0.01) over.push(index);
    if (over.length === 0) return;
    // The worst first, and with it every other chain that shares no slot with one already looked at.
    over.sort((a, b) => excess(b) - excess(a) || a - b);
    seen.fill(0);
    for (const worst of over) {
      if (seen[worst]) continue;
      seen[worst] = 1;
      const down = follow(row, worst, limits.leastBy, 'before', seen);
      const up = follow(row, worst, limits.mostBy, 'after', seen);
      if (down && up) shrink(row, down.end, up.end, [...down.chain, ...up.chain]);
    }
  }
}

/** The chain from a slot to the wall it is held against, or undefined where it joins one already looked at. */
function follow(row: Row, from: number, by: Int32Array, toward: 'before' | 'after', seen: Uint8Array): { chain: Gap[]; end: number } | undefined {
  const chain: Gap[] = [];
  let end = from;
  for (let next = by[end]!; next >= 0; next = by[end]!) {
    const link = row.links[next]!;
    end = link[toward];
    if (seen[end]) return undefined;
    seen[end] = 1;
    chain.push(link);
  }
  return { chain, end };
}

/** Fits one chain between the walls at its two ends. */
function shrink(row: Row, first: number, last: number, chain: readonly Gap[]): void {
  const low = Math.max(row.slots[first]!.low, row.floor[first]! - CLEARANCE);
  const high = Math.min(row.slots[last]!.high, row.ceiling[last]! + CLEARANCE);
  if (high < low && chain.length > 0) {
    // The order asked for cannot be had: the last has to lie before the first. Let go where the two are furthest the wrong way round.
    const wrong = (one: Gap) => row.slots[one.before]!.low - row.slots[one.after]!.high;
    chain.reduce((a, b) => (wrong(b) > wrong(a) ? b : a)).size = -Infinity;
    return;
  }
  const lowClear = row.floor[first]! - low;
  const highClear = high - row.ceiling[last]!;
  const [clear, lane] = shares(high - low, lowClear, highClear, chain.reduce((sum, one) => sum + one.size, 0));
  row.floor[first] = low + lowClear * clear;
  row.ceiling[last] = high - highClear * clear;
  for (const one of chain) one.size *= lane;
}

/** How much of the clearances and of the lanes fits: the clearance gives way first, down to its least, and then both alike. */
function shares(room: number, lowClear: number, highClear: number, lanes: number): [clear: number, lane: number] {
  const clears = lowClear + highClear;
  const least = Math.min(lowClear, MIN_CLEARANCE) + Math.min(highClear, MIN_CLEARANCE);
  const barely = 0.9999;
  if (room >= least + lanes && clears > 0) return [barely * (room - lanes) / clears, 1];
  const scale = barely * Math.max(0, room) / Math.max(1e-6, least + lanes);
  return [clears > 0 ? scale * least / clears : 1, scale];
}

/** The least and the most each slot can be, with the link that says so; -1 where it is the wall. */
function extremes({ slots, floor, ceiling, links, into, out }: Row) {
  const least = Float64Array.from(floor);
  const leastBy = new Int32Array(slots.length).fill(-1);
  for (let index = 0; index < slots.length; index++) {
    for (const by of into[index]!) {
      const pushed = least[links[by]!.before]! + links[by]!.size;
      if (pushed > least[index]!) { least[index] = pushed; leastBy[index] = by; }
    }
  }
  const most = Float64Array.from(ceiling);
  const mostBy = new Int32Array(slots.length).fill(-1);
  for (let index = slots.length - 1; index >= 0; index--) {
    for (const by of out[index]!) {
      const pushed = most[links[by]!.after]! - links[by]!.size;
      if (pushed < most[index]!) { most[index] = pushed; mostBy[index] = by; }
    }
  }
  return { least, leastBy, most, mostBy };
}

/** Least squares by going round the gaps and pushing each apart as far as it lacks, taking back what an earlier push gave too much of. */
function relax({ slots, floor, ceiling, links, into }: Row): Float64Array {
  const places = Float64Array.from(slots, (slot) => slot.wish);
  const give = Float64Array.from(slots, (slot) => 1 / slot.weight);
  const force = new Float64Array(links.length);
  const lowForce = new Float64Array(slots.length);
  const highForce = new Float64Array(slots.length);
  for (let sweep = 0; sweep < ENOUGH_SWEEPS; sweep++) {
    let moved = 0;
    for (let by = 0; by < links.length; by++) {
      const { before, after, size } = links[by]!;
      const push = Math.max(-force[by]!, (size - places[after]! + places[before]!) / (give[before]! + give[after]!));
      if (push === 0) continue;
      force[by]! += push;
      places[before]! -= push * give[before]!;
      places[after]! += push * give[after]!;
      moved = Math.max(moved, Math.abs(push));
    }
    for (let index = 0; index < slots.length; index++) {
      const up = Math.max(-lowForce[index]!, floor[index]! - places[index]!);
      lowForce[index]! += up;
      places[index]! += up;
      const down = Math.max(-highForce[index]!, places[index]! - ceiling[index]!);
      highForce[index]! += down;
      places[index]! -= down;
      moved = Math.max(moved, Math.abs(up), Math.abs(down));
    }
    if (moved < 0.01) break;
  }
  // What the sweeps left a hair short is made exact, from the low wall up and from the high one down.
  for (let index = 0; index < slots.length; index++) {
    places[index] = Math.max(places[index]!, floor[index]!);
    for (const by of into[index]!) places[index] = Math.max(places[index]!, places[links[by]!.before]! + links[by]!.size);
  }
  for (let index = slots.length - 1; index >= 0; index--) {
    // Never through a wall, whatever it costs the gap.
    places[index] = Math.max(slots[index]!.low, Math.min(places[index]!, ceiling[index]!));
    for (const by of into[index]!) {
      const { before, size } = links[by]!;
      places[before] = Math.min(places[before]!, places[index]! - size);
    }
  }
  return places;
}
