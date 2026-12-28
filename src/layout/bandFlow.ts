// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The members of a landscape's four bands, each near what it talks to in the
 * landscape, in as many rows as the band has room for.
 */
import { nodeFigure } from '../model/kinds';
import { placementSize } from '../model/placement';
import { depthForCount } from '../model/bandRoom';
import { BAND_AXIS, BAND_EDGE, BAND_GAP, BAND_INSET, CANVAS_SIZE_LIMITS, MOST_IN_LINE, zoneRect, zoneSizes, type BoardGeometry } from '../model/zones';
import type { DesignElement, DesignModel, ElementId, PlacedNode, ResizableZone } from '../model/types';

/** What a band's own name takes at its start: along a row beside it, and over a column. Its members begin after it. */
const NAME_ROOM = { row: 208, column: 44 } as const;

/**
 * Where one band member wants to sit, derived from the LANDSCAPE nodes it connects
 * to. Both fields are means over those partners' centres.
 */
export interface BandTarget {
  /**
   * Barycentre on the band's FLOW axis (x for rows, y for columns) — the point the
   * member wants its own centre on, so its lines run short and straight.
   */
  centre: number;
  /**
   * Barycentre on the CROSS axis (y for rows, x for columns), i.e. how far out into
   * the landscape the member's partners sit. Used ONLY to break a tie on `centre`
   * — see the tie-break in {@link flowBand}.
   */
  crossCentre: number;
}

/**
 * Barycentre target per band member, keyed off the LANDSCAPE nodes it connects to. A
 * member with NO landscape connection is OMITTED from the map (it has no target);
 * `flowBand` then leaves it near where it already sits.
 */
export function bandTargets(
  model: Pick<DesignModel, 'relations'>,
  placements: PlacedNode[],
  landscapePos: Map<ElementId, { x: number; y: number; width: number; height: number }>,
  direction: 'row' | 'column',
): Map<ElementId, BandTarget> {
  const targets = new Map<ElementId, BandTarget>();
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  // Adjacency once, rather than a walk over every connection per band member.
  // On a landscape with five thousand connections and three hundred chips in
  // the bands that inner loop was a million and a half comparisons for an
  // answer that is two lookups; it is now proportional to the connections plus
  // the members rather than to their product.
  const neighbours = new Map<ElementId, ElementId[]>();
  const link = (from: ElementId, to: ElementId) => {
    const held = neighbours.get(from);
    if (held) held.push(to);
    else neighbours.set(from, [to]);
  };
  for (const conn of model.relations) {
    link(conn.sourceId, conn.targetId);
    // A line from an element to itself was one neighbour to the loop this
    // replaces — the first branch matched and the second never ran.
    if (conn.targetId !== conn.sourceId) link(conn.targetId, conn.sourceId);
  }
  for (const placement of placements) {
    const flow: number[] = [];
    const cross: number[] = [];
    for (const otherId of neighbours.get(placement.id) ?? []) {
      const land = landscapePos.get(otherId);
      if (!land) continue;
      const centreX = land.x + land.width / 2;
      const centreY = land.y + land.height / 2;
      flow.push(direction === 'row' ? centreX : centreY);
      cross.push(direction === 'row' ? centreY : centreX);
    }
    if (flow.length === 0) continue; // no landscape target — omit
    targets.set(placement.id, { centre: mean(flow), crossCentre: mean(cross) });
  }
  return targets;
}

/**
 * Barycentres closer than this are the same one, and the cross axis decides.
 * Sub-pixel differences are noise, not a preference.
 */
const TARGET_TIE_EPSILON = 1;

export interface BandMembers {
  zone: ResizableZone;
  members: readonly PlacedNode[];
  elements: ReadonlyMap<ElementId, DesignElement>;
}

interface Size { along: number; deep: number }

function sizesOf({ zone, members, elements }: BandMembers): Map<ElementId, Size> {
  const row = BAND_AXIS[zone] === 'row';
  return new Map(members.map((placement) => {
    const { width, height } = placementSize(nodeFigure(elements.get(placement.id) as DesignElement, placement.zone), placement);
    return [placement.id, row ? { along: width, deep: height } : { along: height, deep: width }];
  }));
}

/** How many rows of its members a band this deep holds; columns, for a band at the side. */
function linesIn(depth: number, sizes: ReadonlyMap<ElementId, Size>): number {
  const deep = Math.max(...[...sizes.values()].map((size) => size.deep));
  return Math.max(1, Math.floor((depth - 2 * BAND_EDGE + BAND_GAP) / (deep + BAND_GAP)));
}

function lengthIn(lines: number, sizes: ReadonlyMap<ElementId, Size>, axis: 'row' | 'column'): number {
  const all = [...sizes.values()].map((size) => size.along);
  if (all.length === 0) return 0;
  const slots = Math.ceil(all.length / lines);
  const long = lines === 1 ? all.reduce((sum, length) => sum + length, 0) : slots * Math.max(...all);
  return long + (slots - 1) * BAND_GAP + NAME_ROOM[axis] + BAND_INSET;
}

/**
 * The shortest this band can be and still hold its members. Counted with the
 * rows it has room for on the smallest board: a band may be given less depth
 * on a smaller board, and a need that fell as the board grew would never settle.
 */
export function bandNeeds(band: BandMembers, geometry: BoardGeometry | undefined): number {
  const sizes = sizesOf(band);
  if (sizes.size === 0) return 0;
  const smallest = { ...(geometry ?? {}), canvas: { width: CANVAS_SIZE_LIMITS.minWidth, height: CANVAS_SIZE_LIMITS.minHeight } };
  return lengthIn(Math.max(linesIn(zoneSizes(smallest)[band.zone], sizes), leastLines(sizes.size)), sizes, BAND_AXIS[band.zone]);
}

/** How many rows this many are in at least: a row is not made longer than {@link MOST_IN_LINE}. */
const leastLines = (count: number) => Math.ceil(count / MOST_IN_LINE);

/** How deep this band has to be for the rows its members come to; nothing where one will do. */
export function bandDepth(band: BandMembers): number {
  const sizes = sizesOf(band);
  return depthForCount(sizes.size, Math.max(0, ...[...sizes.values()].map((size) => size.deep)));
}

/**
 * Where a band's members stand on this board.
 *
 * One row while they fit in one and are not too many for it: each on the middle of what it talks to in the
 * landscape, pushed off its neighbours no further than it has to be. More rows
 * where they do not, on one set of columns, in the same order. A member that
 * talks to nothing there follows the ones that do, in the order they stood, so
 * a second pass finds the order the first one left.
 */
export function flowBand(band: BandMembers, geometry: BoardGeometry | undefined, targets: ReadonlyMap<ElementId, BandTarget>): PlacedNode[] {
  const { zone, members } = band;
  if (members.length === 0) return [];
  const row = BAND_AXIS[zone] === 'row';
  const rect = zoneRect(zone, geometry);
  const [start, length, depthAt, depth] = row ? [rect.x, rect.width, rect.y, rect.height] : [rect.y, rect.height, rect.x, rect.width];
  const sizes = sizesOf(band);
  const sizeOf = (placement: PlacedNode) => sizes.get(placement.id) as Size;
  const ordered = inOrder(band, sizes, targets, depthAt + depth / 2);
  const most = linesIn(depth, sizes);
  let lines = Math.min(most, leastLines(members.length));
  while (lines < most && lengthIn(lines, sizes, BAND_AXIS[zone]) > length) lines += 1;

  const slotLength = Math.max(...[...sizes.values()].map((size) => size.along));
  const slots = Array.from({ length: Math.ceil(ordered.length / lines) }, (_, slot) => ordered.slice(slot * lines, (slot + 1) * lines));
  const runs = slots.map((slot) => {
    const wanted = slot.flatMap((placement) => targets.get(placement.id)?.centre ?? []);
    return {
      length: lines === 1 ? sizeOf(slot[0]).along : slotLength,
      wanted: wanted.length === 0 ? undefined : wanted.reduce((sum, value) => sum + value, 0) / wanted.length,
    };
  });
  // Beside its name where there is room, and under it rather than off a board a person made short.
  const spare = length - lengthIn(lines, sizes, BAND_AXIS[zone]) + NAME_ROOM[BAND_AXIS[zone]];
  const nameRoom = Math.max(BAND_INSET, Math.min(NAME_ROOM[BAND_AXIS[zone]], spare));
  const starts = spread(runs, start + nameRoom, start + length - BAND_INSET);
  const deep = Math.max(...[...sizes.values()].map((size) => size.deep));
  const block = lines * deep + (lines - 1) * BAND_GAP;
  return slots.flatMap((slot, index) => slot.map((placement, line) => {
    const size = sizeOf(placement);
    const along = Math.round(starts[index] + (runs[index].length - size.along) / 2);
    const across = Math.round(depthAt + (depth - block) / 2 + line * (deep + BAND_GAP) + (deep - size.deep) / 2);
    return row ? { ...placement, x: along, y: across } : { ...placement, x: across, y: along };
  }));
}

/** What they talk to first, then what talks to nothing here, as it stood. */
function inOrder({ zone, members }: BandMembers, sizes: ReadonlyMap<ElementId, Size>, targets: ReadonlyMap<ElementId, BandTarget>, middle: number): PlacedNode[] {
  const row = BAND_AXIS[zone] === 'row';
  const key = (placement: PlacedNode): number[] => {
    const size = sizes.get(placement.id) as Size;
    const target = targets.get(placement.id);
    // A tie on where two want to be is the common case, a landscape in one row: the one whose partner is nearest the
    // band goes first, and the longer runs nest outside it instead of crossing it.
    if (target) return [0, Math.round((target.centre - size.along / 2) / TARGET_TIE_EPSILON), Math.abs(target.crossCentre - middle)];
    const [along, across] = row ? [placement.x, placement.y] : [placement.y, placement.x];
    return [1, Math.round(along + size.along / 2), across];
  };
  const keys = new Map(members.map((placement) => [placement.id, key(placement)]));
  return [...members].sort((a, b) => {
    const [p, q] = [keys.get(a.id) as number[], keys.get(b.id) as number[]];
    return p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || (a.id < b.id ? -1 : 1);
  });
}

/**
 * Starts for a run of members in their order, each as near where it wants to be
 * as its neighbours let it: members that push each other settle together, on
 * the middle one of what they want. Inside the band where it is long enough.
 */
function spread(runs: readonly { length: number; wanted: number | undefined }[], from: number, to: number): number[] {
  const offsets: number[] = [];
  let at = 0;
  for (const run of runs) {
    offsets.push(at);
    at += run.length + BAND_GAP;
  }
  const whole = at - BAND_GAP;
  const middling = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
  const blocks: { first: number; last: number; wants: number[]; at: number }[] = [];
  runs.forEach((run, index) => {
    // One that wants nothing goes along with the one before it.
    const wants = run.wanted === undefined ? [] : [run.wanted - run.length / 2 - offsets[index]];
    blocks.push({ first: index, last: index, wants, at: wants[0] ?? -Infinity });
    while (blocks.length > 1 && blocks[blocks.length - 2].at >= blocks[blocks.length - 1].at) {
      const after = blocks.pop() as (typeof blocks)[number];
      const before = blocks[blocks.length - 1];
      before.last = after.last;
      before.wants.push(...after.wants);
      before.at = before.wants.length > 0 ? middling(before.wants) : -Infinity;
    }
  });
  const starts = new Array<number>(runs.length);
  for (const block of blocks) {
    // Nothing here talks to the landscape: the run stands in the middle of its band.
    const shift = block.at === -Infinity ? (from + to - whole) / 2 : block.at;
    const held = Math.max(from, Math.min(shift, to - whole));
    for (let index = block.first; index <= block.last; index += 1) starts[index] = held + offsets[index];
  }
  return starts;
}
