// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { zoneRect } from '../model/zones';
import type { DesignElement, PlacedNode, ResizableZone } from '../model/types';
import { bandDepth, bandNeeds, flowBand, type BandMembers, type BandTarget } from './bandFlow';

/** Chips of 160 × 56 in the management band, 180 × 96 in the external one. */
function band(zone: ResizableZone, count: number): BandMembers {
  const ids = Array.from({ length: count }, (_, index) => `m${String(index).padStart(2, '0')}`);
  const elements = new Map<string, DesignElement>(ids.map((id) => [id, {
    id, kind: 'application', name: id, lifecycle: 'live', isManaged: true, aspects: {}, ...(zone === 'externalSystems' ? { outside: true as const } : {}),
  }]));
  return { zone, elements, members: ids.map((id): PlacedNode => ({ id, zone, x: 0, y: 0 })) };
}
const board = (width: number, height = 1000) => ({ canvas: { width, height } });
const NOBODY = new Map<string, BandTarget>();
const rows = (placed: readonly PlacedNode[]) => new Set(placed.map((one) => one.y)).size;

describe('flowBand', () => {
  it('keeps to one row while its members fit in one, in the middle where they talk to nothing', () => {
    const placed = flowBand(band('management', 4), board(1200), NOBODY);
    expect(rows(placed)).toBe(1);
    // In the middle of what the band's own name leaves.
    expect(placed[0].x).toBe(208 + (1200 - 208 - 28 - (4 * 160 + 3 * 22)) / 2);
  });

  it('takes a second row rather than run off the board, on the same columns', () => {
    const members = band('management', 12);
    const placed = flowBand(members, board(1200), NOBODY);
    expect(rows(placed)).toBe(2);
    expect(new Set(placed.map((one) => one.x)).size).toBe(6);
    const rect = zoneRect('management', board(1200));
    for (const { x, y } of placed) {
      expect(x).toBeGreaterThanOrEqual(rect.x);
      expect(x + 160).toBeLessThanOrEqual(rect.x + rect.width);
      expect(y).toBeGreaterThanOrEqual(rect.y);
      expect(y + 56).toBeLessThanOrEqual(rect.y + rect.height);
    }
  });

  it('asks the board for the length its members need in as many rows as it holds', () => {
    expect(bandNeeds(band('management', 12), undefined)).toBe(6 * 160 + 5 * 22 + 208 + 28);
    // One external system is as wide as its band, so eight are a column of eight.
    expect(bandNeeds(band('externalSystems', 8), undefined)).toBe(8 * 96 + 7 * 22 + 44 + 28);
    expect(bandNeeds(band('actors', 0), undefined)).toBe(0);
  });

  it('finds the order it left on a second pass, wherever the ones that talk to nothing stood', () => {
    const members = band('management', 5);
    const targets = new Map([['m03', { centre: 900, crossCentre: 0 }], ['m01', { centre: 860, crossCentre: 0 }]]);
    const first = flowBand(members, board(1200), targets);
    expect(flowBand({ ...members, members: [...first].reverse() }, board(1200), targets)).toEqual(first);
  });

  it('stands several that want one place round it, and not off to one side', () => {
    const centre = 600;
    const members = band('management', 3);
    const placed = flowBand(members, board(1200), new Map(members.members.map(({ id }) => [id, { centre, crossCentre: 0 }])));
    expect(placed[1].x + 80).toBe(centre);
  });
});

describe('a band with more members than one line takes', () => {
  it('stands in as many lines as it needs, eight to a line, on a board wide enough for one', () => {
    expect(rows(flowBand(band('management', 8), board(3000), NOBODY))).toBe(1);
    expect(rows(flowBand(band('management', 9), board(3000), NOBODY))).toBe(2);
  });

  it('asks for the depth those lines take, and for none where one line does', () => {
    expect(bandDepth(band('externalSystems', 8))).toBe(0);
    expect(bandDepth(band('externalSystems', 9))).toBe(2 * 12 + 2 * 180 + 22);
    expect(bandDepth(band('management', 17))).toBe(2 * 12 + 3 * 56 + 2 * 22);
  });
});
