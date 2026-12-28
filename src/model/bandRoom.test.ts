// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { growBands, roomInBand, type BandBoard } from './bandRoom';
import { NODE_SIZES, placementRect, rectsIntersect } from './placement';
import type { PlacedNode, ResizableZone } from './types';
import { BAND_AXIS, CANVAS_SIZE_LIMITS, MOST_IN_LINE, RESIZABLE_ZONES, zoneForPoint, zoneRect } from './zones';

const FIGURE = { actors: 'actor', management: 'managementTool', inputChannels: 'inputChannel', externalSystems: 'externalSystem' } as const;

const landscapeCard: PlacedNode = { id: 'app', zone: 'landscape', x: 700, y: 400 };

const empty: BandBoard = { geometry: undefined, nodes: [{ placement: landscapeCard, figure: 'application' }], groups: [], routes: [] };

/** The board after `count` cards were added to a band one at a time, as a person adds them. */
function filled(zone: ResizableZone, count: number, from: BandBoard = empty): BandBoard {
  let board = from;
  const figure = FIGURE[zone];
  for (let at = 0; at < count; at += 1) {
    const { position, growth } = roomInBand(board, zone, figure);
    const moved = new Map((growth?.nodes ?? []).map((node) => [node.id, node]));
    board = {
      geometry: growth ? { canvas: growth.canvas, zones: growth.zones } : board.geometry,
      nodes: [
        ...board.nodes.map((one) => ({ ...one, placement: moved.get(one.placement.id) ?? one.placement })),
        { placement: { id: `${zone}${at}`, zone, ...position }, figure },
      ],
      groups: board.groups, routes: board.routes,
    };
  }
  return board;
}

const rectsIn = (board: BandBoard, zone: ResizableZone) =>
  board.nodes.filter(({ placement }) => placement.zone === zone).map((one) => placementRect(one.figure, one.placement));

describe('a band filled one card at a time', () => {
  it.each(RESIZABLE_ZONES)('keeps every card in %s, off the others, at most eight to a line', (zone) => {
    for (const count of [1, 8, 9, 17, 20]) {
      const board = filled(zone, count);
      const band = zoneRect(zone, board.geometry);
      const rects = rectsIn(board, zone);
      expect(rects).toHaveLength(count);
      for (const rect of rects) {
        expect(rect.x).toBeGreaterThanOrEqual(band.x);
        expect(rect.y).toBeGreaterThanOrEqual(band.y);
        expect(rect.x + rect.width).toBeLessThanOrEqual(band.x + band.width);
        expect(rect.y + rect.height).toBeLessThanOrEqual(band.y + band.height);
        expect(zoneForPoint({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, board.geometry)).toBe(zone);
      }
      expect(rects.some((rect, at) => rects.slice(at + 1).some((other) => rectsIntersect(rect, other)))).toBe(false);
      const lines = new Map<number, number>();
      for (const rect of rects) {
        const across = BAND_AXIS[zone] === 'row' ? rect.y : rect.x;
        lines.set(across, (lines.get(across) ?? 0) + 1);
      }
      expect(Math.max(...lines.values())).toBeLessThanOrEqual(MOST_IN_LINE);
    }
  });

  it('starts a second column with the ninth, and not before', () => {
    const columns = (count: number) => new Set(rectsIn(filled('externalSystems', count), 'externalSystems').map((rect) => rect.x)).size;
    expect(columns(8)).toBe(1);
    expect(columns(9)).toBe(2);
  });

  it('leaves the board alone while there is room', () => {
    expect(filled('actors', 3).geometry).toBeUndefined();
  });

  it('puts the next one back in a line that lost one', () => {
    const full = filled('externalSystems', 9);
    const gone = rectsIn(full, 'externalSystems')[3];
    const left = { ...full, nodes: full.nodes.filter(({ placement }) => placement.id !== 'externalSystems3') };
    const { position, growth } = roomInBand(left, 'externalSystems', 'externalSystem');
    expect(growth).toBeUndefined();
    expect(position.x).toBe(gone.x);
  });

  it('goes on as before on a board that may not be larger', () => {
    const { maxWidth: width, maxHeight: height } = CANVAS_SIZE_LIMITS;
    const board = filled('management', 60, { ...empty, geometry: { canvas: { width, height }, zones: { management: { size: height } } } });
    expect(board.geometry?.canvas).toEqual({ width, height });
  });
});

describe('a band that grew', () => {
  const around: BandBoard = {
    geometry: undefined,
    nodes: [
      { placement: landscapeCard, figure: 'application' },
      { placement: { id: 'left', zone: 'inputChannels', x: 30, y: 300 }, figure: 'inputChannel' },
      { placement: { id: 'right', zone: 'externalSystems', x: 1460, y: 300 }, figure: 'externalSystem' },
      { placement: { id: 'below', zone: 'management', x: 300, y: 920 }, figure: 'managementTool' },
    ],
    groups: [{ id: 'g', x: 680, y: 380, width: 240, height: 180 }],
    routes: [{ relationId: 'r', waypoints: [{ x: 600, y: 330 }, { x: 600, y: 460 }], labelPosition: { x: 600, y: 400 }, source: 'manual' }],
  };

  it('moves what is under a deeper top row down with it, lines and groups too', () => {
    const growth = growBands(around, [{ zone: 'actors', depth: 230 }])!;
    expect(growth.canvas).toEqual({ width: 1680, height: 1120 });
    expect(growth.zones.actors).toEqual({ size: 230 });
    expect(Object.fromEntries(growth.nodes.map((node) => [node.id, node.y]))).toEqual({ app: 480, left: 380, right: 380, below: 1000 });
    expect(growth.groups[0].y).toBe(460);
    expect(growth.routes[0]).toMatchObject({ waypoints: [{ x: 600, y: 410 }, { x: 600, y: 540 }], labelPosition: { x: 600, y: 480 } });
  });

  it('grows outwards at the right and at the foot, where nothing has to move', () => {
    const growth = growBands(around, [{ zone: 'externalSystems', depth: 410 }])!;
    expect(growth.canvas.width).toBe(1840);
    expect(growth.nodes).toEqual([]);
    expect(growBands(around, [{ zone: 'management', depth: 240 }])!.nodes).toEqual([]);
  });

  it('is nothing where every band is large enough', () => {
    expect(growBands(around, [{ zone: 'actors', depth: 100 }, { zone: 'management', length: 900 }])).toBeUndefined();
  });

  it('has a board that lets it be as deep as it has to be', () => {
    const small: BandBoard = { ...around, geometry: { canvas: { width: 840, height: 520 } } };
    const growth = growBands(small, [{ zone: 'actors', depth: 240 }])!;
    expect(zoneRect('actors', growth).height).toBe(240);
    expect(NODE_SIZES.actor.height).toBeLessThan(240);
  });
});
