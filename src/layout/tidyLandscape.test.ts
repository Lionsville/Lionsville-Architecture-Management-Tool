// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** A whole landscape, by what every Tidy of one keeps to and never by coordinates. */
import { describe, expect, it } from 'vitest';
import { nodeFigure } from '../model/kinds';
import { placementSize } from '../model/placement';
import { laidOut } from '../model/testFixtures';
import type { DesignDiagram, DesignElement, DesignModel, Layer7Zone, PlacedNode, Rect, Relation } from '../model/types';
import { CANVAS_SIZE_LIMITS, zoneRect } from '../model/zones';
import { drawing, holds, meet, shuffled } from './arrange/testing/madeUp';
import { DEFAULT_TIDY_OPTIONS, tidyLayer7, type TidyOptions, type TidyResult } from './tidy';

const BANDS: [Layer7Zone, number][] = [['actors', 5], ['inputChannels', 4], ['externalSystems', 6], ['management', 14]];

/** Twenty-six applications, most in one of five groups, and members in every band, with lines between them all. */
function landscape(): { model: DesignModel; diagram: DesignDiagram } {
  const next = drawing(21);
  const placements: PlacedNode[] = Array.from({ length: 26 }, (_, index) => ({
    id: `app${index}`, zone: 'landscape', x: index * 30, y: index * 17, ...(next() < 0.85 ? { group: `group${Math.floor(index / 5.2)}` } : {}),
  }));
  for (const [zone, count] of BANDS) for (let index = 0; index < count; index += 1) placements.push({ id: `${zone}${index}`, zone, x: index * 40, y: index * 5 });
  const elements: DesignElement[] = placements.map(({ id, zone }) => ({
    id, kind: zone === 'actors' ? 'actor' : 'application', name: id, lifecycle: 'live', isManaged: true, aspects: {}, ...(zone === 'externalSystems' ? { outside: true as const } : {}),
  }));
  const relations: Relation[] = [];
  const line = (sourceId: string, targetId: string) => {
    if (sourceId !== targetId) relations.push({ type: 'flow', id: `${sourceId}-${targetId}-${relations.length}`, sourceId, targetId, isBidirectional: false });
  };
  for (let index = 0; index < 34; index += 1) {
    const from = Math.floor(next() * 25);
    line(`app${from}`, `app${Math.min(25, from + 1 + Math.floor(next() * 6))}`);
  }
  const some = () => `app${Math.floor(next() * 26)}`;
  for (let index = 0; index < 5; index += 1) line(`actors${index}`, some());
  for (let index = 0; index < 4; index += 1) line(`inputChannels${index}`, some());
  for (let index = 0; index < 6; index += 1) line(some(), `externalSystems${index}`);
  const diagram = laidOut({ id: 'd', kind: 'layer7', name: 'd', placements });
  return { model: { name: 'ACME', elements, relations, diagrams: [diagram] }, diagram };
}

function framesOf(model: DesignModel, result: TidyResult): Map<string, Rect> {
  const byId = new Map(model.elements.map((element) => [element.id, element]));
  return new Map(result.placements.map((placement) => [placement.id, { x: placement.x, y: placement.y, ...placementSize(nodeFigure(byId.get(placement.id)!, placement.zone), placement) }]));
}
const options = (extra: Partial<TidyOptions>): TidyOptions => ({ ...DEFAULT_TIDY_OPTIONS, ...extra });
const CELLS: [string, Partial<TidyOptions>][] = [
  ['everything free', {}],
  ['across', { direction: 'horizontal' }],
  ['groups across, their members down', { direction: 'hybrid' }],
  ['compact', { density: 'compact' }],
  ['where the groups stand pinned', { pinGroups: true }],
  ['what is inside them pinned', { pinGroupContents: true }],
  ['both pinned', { pinGroups: true, pinGroupContents: true }],
];

describe('a landscape after a Tidy', () => {
  it.each(CELLS.slice(0, 4))('%s: nothing over anything else, each member in its group and in its band', async (_, extra) => {
    const { model, diagram } = landscape();
    const result = await tidyLayer7(model, diagram, options(extra));
    const frames = framesOf(model, result);
    const all = [...frames];
    expect(all.flatMap(([id, one], index) => all.slice(index + 1).filter(([, other]) => meet(one, other)).map(([other]) => `${id} ${other}`))).toEqual([]);
    const groups = result.domainGroups ?? [];
    expect(groups).toHaveLength(5);
    expect(groups.some((one, index) => groups.slice(index + 1).some((other) => meet(one, other)))).toBe(false);
    const board = { ...diagram.geometry, canvas: result.canvas };
    for (const { id, zone, group } of result.placements) {
      expect(holds(zoneRect(zone ?? 'landscape', board), frames.get(id)!), `${id} is outside its band`).toBe(true);
      for (const rect of groups) {
        if (rect.id === group) expect(holds(rect, frames.get(id)!)).toBe(true);
        else expect(meet(rect, frames.get(id)!)).toBe(false);
      }
    }
  });

  it.each(CELLS)('%s: a second press moves nothing', async (_, extra) => {
    const { model, diagram } = landscape();
    const first = await tidyLayer7(model, diagram, options(extra));
    const again = laidOut({ id: 'd', kind: 'layer7', name: 'd', placements: first.placements, layoutConfig: { canvas: first.canvas, domainGroups: first.domainGroups } });
    const second = await tidyLayer7({ ...model, diagrams: [again] }, again, options(extra));
    const spots = (result: TidyResult) => result.placements.map(({ id, x, y }) => ({ id, x, y })).sort((a, b) => a.id.localeCompare(b.id));
    expect(spots(second)).toEqual(spots(first));
    expect(second.canvas).toEqual(first.canvas);
    expect(second.domainGroups).toEqual(first.domainGroups);
  });

  it('is the same whatever order its members and lines are kept in', async () => {
    const { model, diagram } = landscape();
    const other = { ...diagram, members: shuffled(diagram.members ?? [], 3) };
    const [first, second] = [
      await tidyLayer7(model, diagram),
      await tidyLayer7({ ...model, elements: shuffled(model.elements, 4), relations: shuffled(model.relations, 5), diagrams: [other] }, other),
    ];
    expect([...framesOf(model, second)].sort()).toEqual([...framesOf(model, first)].sort());
    expect(second.canvas).toEqual(first.canvas);
  });

  it('is no larger than it needs, bands and all', async () => {
    const { model, diagram } = landscape();
    const result = await tidyLayer7(model, diagram);
    const boxes = [...framesOf(model, result).values()].reduce((sum, one) => sum + one.width * one.height, 0);
    const { width, height } = result.canvas!;
    expect(boxes / (width * height)).toBeGreaterThan(0.2);
    expect(width / height).toBeGreaterThan(1);
    expect(width / height).toBeLessThan(2.4);
  });

  it('leaves one application on about the smallest board there is', async () => {
    const { model, diagram } = landscape();
    const alone = { ...diagram, members: (diagram.members ?? []).filter((member) => member.id === 'app0') };
    const { canvas } = await tidyLayer7(model, alone);
    expect(canvas!.width).toBe(CANVAS_SIZE_LIMITS.minWidth);
    expect(canvas!.height).toBeLessThan(CANVAS_SIZE_LIMITS.minHeight + 100);
  });
});
