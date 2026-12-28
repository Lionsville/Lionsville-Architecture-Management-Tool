// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Room in a landscape's bands for one more.
 *
 * A band was as deep as it was, and the card past its last slot was put outside
 * it. A band is a row or a column of at most {@link MOST_IN_LINE}, the board
 * growing along with it that far; past that a next row or column starts and the
 * band grows deeper. What stands beside a band that grew moves over by as much,
 * so nothing on the board stands to anything else other than it did.
 */
import { nodeFigure, type NodeFigure } from './kinds';
import { placeOn, transaction, type Command } from './commands';
import {
  costOf, freeZonePosition, nodeGeometryOf, NODE_SIZES, placedNodes, placementRect, seedPlacement,
  type PlacementSeed, type SlotObstacles,
} from './placement';
import { edgeRoutesOf } from './routes';
import type { DesignDiagram, DomainGroupRect, EdgeRoute, ElementId, Layer7Zone, PlacedNode, Point, Rect, ResizableZone } from './types';
import {
  BAND_AXIS, BAND_EDGE, BAND_GAP, BAND_INSET, canvasRect, clampCanvasSize, MOST_IN_LINE, RESIZABLE_ZONES,
  zoneForPoint, zoneRect, zoneSizes, boardForDepth, type BoardGeometry,
} from './zones';

/** A landscape as this reads one: what stands on it, and everything that has to move with the board. */
export interface BandBoard {
  geometry: BoardGeometry | undefined;
  nodes: readonly { placement: PlacedNode; figure: NodeFigure }[];
  groups: readonly DomainGroupRect[];
  routes: readonly EdgeRoute[];
}

/** The board after a band grew: its numbers, and what moved over, at where it now is. */
export interface BandGrowth {
  canvas: { width: number; height: number };
  zones: NonNullable<BoardGeometry['zones']>;
  nodes: PlacedNode[];
  groups: DomainGroupRect[];
  routes: EdgeRoute[];
}

/** What a band has to be at least: from its outer edge inwards, and along it. */
export interface BandWant { zone: ResizableZone; depth?: number; length?: number }

const isBand = (zone: Layer7Zone): zone is ResizableZone => zone !== 'landscape';

/**
 * The board with these bands as large as they have to be, or nothing where they
 * are already. Everything keeps its place in its own band or in the landscape,
 * whose corner is what moved.
 */
export function growBands(board: BandBoard, wants: readonly BandWant[]): BandGrowth | undefined {
  const before = board.geometry;
  const sizes = zoneSizes(before);
  const now = canvasRect(before);
  let { width, height } = now;
  let [deepestRow, deepestColumn] = [0, 0];
  const zones: NonNullable<BoardGeometry['zones']> = { ...before?.zones };
  let grew = false;
  for (const { zone, depth = 0, length = 0 } of wants) {
    const deeper = Math.max(0, Math.ceil(depth) - sizes[zone]);
    const rect = zoneRect(zone, before);
    const row = BAND_AXIS[zone] === 'row';
    const longer = Math.max(0, Math.ceil(length) - (row ? rect.width : rect.height));
    if (deeper === 0 && longer === 0) continue;
    grew = true;
    if (deeper > 0) zones[zone] = { size: sizes[zone] + deeper };
    // The two rows lie over each other and the two columns side by side, so depth adds up; a length is the longest one's.
    if (row) { height += deeper; deepestRow = Math.max(deepestRow, longer); } else { width += deeper; deepestColumn = Math.max(deepestColumn, longer); }
    if (deeper > 0 && row) height = Math.max(height, boardForDepth(zone, sizes[zone] + deeper));
    if (deeper > 0 && !row) width = Math.max(width, boardForDepth(zone, sizes[zone] + deeper));
  }
  if (!grew) return undefined;
  const canvas = clampCanvasSize({ width: width + deepestRow, height: height + deepestColumn });
  // A larger board lets a band be deeper than the smaller one did: one that asked for nothing stays as it is drawn.
  for (const zone of RESIZABLE_ZONES) {
    if (zones[zone]?.size !== sizes[zone] && !wants.some((want) => want.zone === zone && (want.depth ?? 0) > sizes[zone])
      && zoneSizes({ canvas, zones })[zone] !== sizes[zone]) zones[zone] = { size: sizes[zone] };
  }
  const after: BoardGeometry = { canvas, zones };
  const by = new Map((['landscape', ...RESIZABLE_ZONES] as const).map((zone) => {
    const [from, to] = [zoneRect(zone, before), zoneRect(zone, after)];
    return [zone, { x: to.x - from.x, y: to.y - from.y }] as const;
  }));
  const shift = <T extends Point>(at: T, zone: Layer7Zone): T => {
    const { x, y } = by.get(zone)!;
    return x === 0 && y === 0 ? at : { ...at, x: at.x + x, y: at.y + y };
  };
  const moved = <T>(all: readonly T[], one: (item: T) => T): T[] => all.flatMap((item) => { const next = one(item); return next === item ? [] : [next]; });
  return {
    canvas,
    zones,
    nodes: moved(board.nodes.map(({ placement }) => placement), (placement) => shift(placement, placement.zone ?? 'landscape')),
    groups: moved(board.groups, (group) => shift(group, 'landscape')),
    routes: moved(board.routes, (route) => {
      const follow = (point: Point) => shift(point, zoneForPoint(point, before));
      const waypoints = route.waypoints.map(follow);
      const labelPosition = route.labelPosition && follow(route.labelPosition);
      return labelPosition === route.labelPosition && waypoints.every((point, at) => point === route.waypoints[at])
        ? route : { ...route, waypoints, ...(labelPosition ? { labelPosition } : {}) };
    }),
  };
}

/** What the growth is as commands, for the step that asked for the room. */
export function growthCommands(diagramId: string, growth: BandGrowth): Command[] {
  return [
    { type: 'board.set', diagramId, patch: { canvas: growth.canvas, zones: growth.zones } },
    ...(growth.nodes.length > 0 ? [{ type: 'node.set' as const, diagramId, nodes: growth.nodes.map(nodeGeometryOf) }] : []),
    ...(growth.groups.length > 0 ? [{ type: 'box.set' as const, diagramId, boxes: growth.groups }] : []),
    ...(growth.routes.length > 0 ? [{ type: 'route.set' as const, diagramId, routes: growth.routes }] : []),
  ];
}

/** One row or column of a band as it stands: how far it reaches across the band, and where its last card ends. */
interface Line { from: number; to: number; ends: number; starts: number; count: number }

/**
 * Where one more card of this figure goes in a band, and the band grown to hold
 * it where it has to be: a free place in a line that is not full, else the end of
 * one, else a next line. On a board that is as large as one may be there is no
 * more room to make, and the card goes where it always went.
 */
export function roomInBand(
  board: BandBoard, zone: ResizableZone, figure: NodeFigure, avoid?: SlotObstacles,
): { position: Point; growth?: BandGrowth } {
  const size = NODE_SIZES[figure];
  const row = BAND_AXIS[zone] === 'row';
  const band = zoneRect(zone, board.geometry);
  const occupied = board.nodes.filter(({ placement }) => placement.zone === zone).map((one) => placementRect(one.figure, one.placement));
  const lines = linesOf(occupied, row);
  const free = freeZonePosition(zone, figure, occupied, board.geometry, avoid);
  const cost = (at: Point) => costOf({ ...at, ...size }, occupied, avoid);
  const inside = free.x + size.width <= band.x + band.width && free.y + size.height <= band.y + band.height;
  const across = (at: Point): [number, number] => (row ? [at.y, at.y + size.height] : [at.x, at.x + size.width]);
  const beside = lines.filter((line) => across(free)[0] < line.to && across(free)[1] > line.from);
  if (inside && Number.isFinite(cost(free)) && beside.every((line) => line.count < MOST_IN_LINE)) {
    // In line with the ones already there, where that costs nothing.
    const level = beside.length === 1 ? (row ? { x: free.x, y: beside[0].from } : { x: beside[0].from, y: free.y }) : free;
    return { position: cost(level) <= cost(free) ? level : free };
  }

  const open = lines.filter((line) => line.count < MOST_IN_LINE).sort((a, b) => a.ends - b.ends)[0];
  const [along, deep] = open
    ? [open.ends + BAND_GAP, open.from]
    : [Math.min(...lines.map((line) => line.starts)), Math.max(...lines.map((line) => line.to)) + BAND_GAP];
  const at = row ? { x: along, y: deep } : { x: deep, y: along };
  const growth = growBands(board, [{
    zone,
    depth: across(at)[1] + BAND_EDGE - (row ? band.y : band.x),
    length: row ? at.x + size.width + BAND_INSET - band.x : at.y + size.height + BAND_INSET - band.y,
  }]);
  const after = zoneRect(zone, growth ?? board.geometry);
  const position = { x: at.x + after.x - band.x, y: at.y + after.y - band.y };
  const holds = position.x + size.width <= after.x + after.width && position.y + size.height <= after.y + after.height;
  if (!holds) return { position: free };
  return { position, ...(growth ? { growth } : {}) };
}

/** The rows or columns a band's cards stand in: the ones that lie over each other across it are one line. */
function linesOf(occupied: readonly Rect[], row: boolean): Line[] {
  const lines: Line[] = [];
  const runs = occupied.map((rect) => (row
    ? { from: rect.y, to: rect.y + rect.height, starts: rect.x, ends: rect.x + rect.width }
    : { from: rect.x, to: rect.x + rect.width, starts: rect.y, ends: rect.y + rect.height }));
  for (const run of runs.sort((a, b) => a.from - b.from)) {
    const last = lines[lines.length - 1];
    if (!last || run.from >= last.to) { lines.push({ ...run, count: 1 }); continue; }
    last.to = Math.max(last.to, run.to);
    last.starts = Math.min(last.starts, run.starts);
    last.ends = Math.max(last.ends, run.ends);
    last.count += 1;
  }
  return lines;
}

/** A landscape read off the file's shape of a view. */
export function bandBoardOf(
  diagram: Pick<DesignDiagram, 'id' | 'kind' | 'members' | 'lines' | 'geometry'>,
  figureOf: (id: ElementId, zone: Layer7Zone | undefined) => NodeFigure | undefined,
  except?: ElementId,
): BandBoard {
  return {
    geometry: diagram.geometry,
    nodes: placedNodes(diagram).flatMap((placement) => {
      const figure = figureOf(placement.id, placement.zone);
      return figure && placement.id !== except ? [{ placement, figure }] : [];
    }),
    groups: diagram.geometry?.groups ?? [],
    routes: edgeRoutesOf(diagram),
  };
}

/**
 * A thing drawn on a view, as one command: its place ({@link seedPlacement}), and
 * on a landscape the room its band had to make for it. A place somebody pointed at
 * is that place, and makes nothing move.
 */
export function drawOn(
  seed: PlacementSeed,
  diagram: DesignDiagram,
  elementId: ElementId,
  figureOf: (id: ElementId, zone: Layer7Zone | undefined) => NodeFigure | undefined,
  avoid?: SlotObstacles,
): Command {
  const placement = seedPlacement(seed, diagram, elementId, figureOf, avoid);
  const zone = placement.zone;
  if (diagram.kind !== 'layer7' || seed.position || zone === undefined || !isBand(zone)) return placeOn(diagram.id, [placement]);
  const { position, growth } = roomInBand(bandBoardOf(diagram, figureOf, elementId), zone, nodeFigure(seed, zone), avoid);
  return transaction([...(growth ? growthCommands(diagram.id, growth) : []), placeOn(diagram.id, [{ ...placement, ...position }])]);
}

/** How deep a band has to be for this many cards, the deepest of them this deep: nothing said for one line of them. */
export function depthForCount(count: number, deep: number): number {
  const lines = Math.ceil(count / MOST_IN_LINE);
  return lines <= 1 ? 0 : 2 * BAND_EDGE + lines * deep + (lines - 1) * BAND_GAP;
}
