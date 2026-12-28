// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A container diagram laid out as an architect draws it, asserted as what it
 * keeps to and never as coordinates: who stands above, what below, which bands
 * there are and in which order, how much of the board is used.
 */
import { describe, expect, it } from 'vitest';
import { laidOut } from '../model/testFixtures';
import { containerBoxSize } from '../model/placement';
import type { DesignDiagram, DesignElement, DesignModel, PlacedNode, Rect } from '../model/types';
import { categoryBands, placedBands } from './categoryLayers';
import { shuffled } from './arrange/testing/madeUp';
import { LayoutRefused } from './layoutRefusal';
import { DEFAULT_TIDY_OPTIONS, layersByCategory, MAX_TIDY_NODES, tidyContainer, tidyLayer7, type TidyOptions, type TidyResult } from './tidy';

const LAYERS: Record<string, string[]> = {
  'Data': ['orders-db', 'stock-db', 'files'],
  'Channels': ['web', 'mobile', 'desk'],
  'Services > Orders': ['order-api', 'pricing', 'basket', 'returns', 'promises'],
  'Services > Stock': ['stock-api', 'picking', 'counting'],
};
const LINES = ('clerk>desk customer>web customer>mobile web>order-api mobile>order-api desk>stock-api order-api>pricing order-api>basket '
  + 'basket>stock-api returns>stock-api promises>pricing order-api>orders-db pricing>orders-db returns>orders-db stock-api>stock-db '
  + 'picking>stock-db counting>stock-db promises>files picking>carrier order-api>bank').split(' ');

const element = (id: string, kind: DesignElement['kind'], extra: Partial<DesignElement> = {}): DesignElement =>
  ({ id, kind, name: id, lifecycle: 'live', isManaged: true, aspects: {}, ...extra });

function shop(categoryOf: (category: string) => string | undefined = (category) => category): { model: DesignModel; diagram: DesignDiagram } {
  const elements = [
    element('shop', 'application'), element('clerk', 'actor'), element('customer', 'actor'),
    element('carrier', 'application', { outside: true }), element('bank', 'application', { outside: true }),
    ...Object.entries(LAYERS).flatMap(([category, ids]) => ids.map((id) => element(id, 'component', { parentId: 'shop', category: categoryOf(category) }))),
  ];
  const diagram = laidOut({
    id: 'd', kind: 'container', name: 'd', applicationElementId: 'shop',
    placements: elements.map((one, index) => ({ id: one.id, x: index * 10, y: 700 - index * 10 })),
  });
  const relations = LINES.map((line) => {
    const [sourceId, targetId] = line.split('>');
    return { type: 'flow' as const, id: line, sourceId, targetId, isBidirectional: false };
  });
  return { model: { name: 'ACME', elements, relations, diagrams: [diagram] }, diagram };
}

/** Every box as it is drawn, and the boundary. */
function drawn(model: DesignModel, result: TidyResult): { boxes: Map<string, Rect>; boundary: Rect } {
  const byId = new Map(model.elements.map((one) => [one.id, one]));
  const boundary = result.placements.find((one) => one.id === 'shop') as PlacedNode;
  return {
    boundary: { x: boundary.x, y: boundary.y, width: boundary.width ?? 0, height: boundary.height ?? 0 },
    boxes: new Map(result.placements.filter((one) => one !== boundary).map((one) => {
      const { kind } = byId.get(one.id)!;
      return [one.id, { x: one.x, y: one.y, ...containerBoxSize(kind === 'actor' || kind === 'component' ? kind : 'application', one) }];
    })),
  };
}
const inside = (outer: Rect, inner: Rect, by = 0) =>
  inner.x - by >= outer.x && inner.y - by >= outer.y && inner.x + inner.width + by <= outer.x + outer.width && inner.y + inner.height + by <= outer.y + outer.height;
const meet = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const options = (extra: Partial<TidyOptions>): TidyOptions => ({ ...DEFAULT_TIDY_OPTIONS, ...extra });
const CONTAINERS = Object.values(LAYERS).flat();

describe('tidyContainer — with its layers named', () => {
  it('stands the people above the application and what is outside below it', async () => {
    const { model, diagram } = shop();
    const { boxes, boundary } = drawn(model, await tidyContainer(model, diagram));
    for (const id of ['clerk', 'customer']) expect(boxes.get(id)!.y + boxes.get(id)!.height).toBeLessThan(boundary.y);
    for (const id of ['carrier', 'bank']) expect(boxes.get(id)!.y).toBeGreaterThan(boundary.y + boundary.height);
    // What the boundary is drawn with at the least, so the stored rect is the one a reader sees.
    for (const id of CONTAINERS) expect(inside(boundary, boxes.get(id)!, 56)).toBe(true);
    const all = [...boxes.values()];
    expect(all.some((one, index) => all.slice(index + 1).some((other) => meet(one, other)))).toBe(false);
  });

  it('draws a band per layer, in the order the lines run from the people to the outside', async () => {
    const { model, diagram } = shop();
    const { boxes } = drawn(model, await tidyContainer(model, diagram));
    const bands = categoryBands(CONTAINERS.map((id) => ({ id, ...boxes.get(id)!, category: model.elements.find((one) => one.id === id)!.category })));
    expect(bands.map((band) => band.category)).toEqual(['Channels', 'Services', 'Data']);
  });

  it('keeps the bands and their names inside the boundary', async () => {
    const { model, diagram } = shop();
    const { boxes, boundary } = drawn(model, await tidyContainer(model, diagram));
    const bands = categoryBands(CONTAINERS.map((id) => ({ id, ...boxes.get(id)!, category: model.elements.find((one) => one.id === id)!.category })));
    for (const { rect } of bands) expect(inside(boundary, rect)).toBe(true);
  });

  it('holds the blocks of one layer apart, side by side', async () => {
    const { model, diagram } = shop();
    const { boxes } = drawn(model, await tidyContainer(model, diagram));
    const around = (ids: string[]) => {
      const rects = ids.map((id) => boxes.get(id)!);
      const x = Math.min(...rects.map((one) => one.x));
      const y = Math.min(...rects.map((one) => one.y));
      return { x, y, width: Math.max(...rects.map((one) => one.x + one.width)) - x, height: Math.max(...rects.map((one) => one.y + one.height)) - y };
    };
    const [orders, stock] = [around(LAYERS['Services > Orders']), around(LAYERS['Services > Stock'])];
    expect(meet(orders, stock)).toBe(false);
    expect(orders.y).toBe(stock.y);
  });

  it('stands the people at the start and the outside at the end when it runs across', async () => {
    const { model, diagram } = shop();
    const { boxes, boundary } = drawn(model, await tidyContainer(model, diagram, options({ direction: 'horizontal' })));
    expect(boxes.get('clerk')!.x + boxes.get('clerk')!.width).toBeLessThan(boundary.x);
    expect(boxes.get('bank')!.x).toBeGreaterThan(boundary.x + boundary.width);
  });
});

describe('tidyContainer — the board as a whole', () => {
  const VARIANTS: [string, Partial<TidyOptions>, ReturnType<typeof shop>][] = [
    ['by its layers', {}, shop()],
    ['with no layer named', {}, shop(() => undefined)],
    ['compact', { density: 'compact' }, shop()],
    ['its contents pinned', { pinGroupContents: true }, shop()],
    ['its boundary pinned', { pinGroups: true }, shop()],
    ['hybrid', { direction: 'hybrid' }, shop()],
  ];

  it.each(VARIANTS)('%s: a second press moves nothing', async (_, extra, { model, diagram }) => {
    const first = await tidyContainer(model, diagram, options(extra));
    const again = laidOut({ id: 'd', kind: 'container', name: 'd', applicationElementId: 'shop', placements: first.placements });
    expect((await tidyContainer({ ...model, diagrams: [again] }, again, options(extra))).placements).toEqual(first.placements);
  });

  it.each(VARIANTS.slice(0, 2))('%s: the same whatever order its members and lines are kept in', async (_, extra, { model, diagram }) => {
    const first = await tidyContainer(model, diagram, options(extra));
    const other = { ...diagram, members: shuffled(diagram.members ?? [], 3) };
    const second = await tidyContainer({ ...model, elements: shuffled(model.elements, 4), relations: shuffled(model.relations, 5), diagrams: [other] }, other, options(extra));
    const byId = (result: TidyResult) => [...result.placements].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(second)).toEqual(byId(first));
  });

  it.each(VARIANTS.slice(0, 2))('%s: a quarter of the board or more is boxes, and it is shaped like a window', async (_, extra, { model, diagram }) => {
    const { boxes, boundary } = drawn(model, await tidyContainer(model, diagram, options(extra)));
    const all = [...boxes.values(), boundary];
    const width = Math.max(...all.map((one) => one.x + one.width)) - Math.min(...all.map((one) => one.x));
    const height = Math.max(...all.map((one) => one.y + one.height)) - Math.min(...all.map((one) => one.y));
    expect([...boxes.values()].reduce((sum, one) => sum + one.width * one.height, 0) / (width * height)).toBeGreaterThan(0.25);
    expect(width / height).toBeGreaterThan(0.8);
    expect(width / height).toBeLessThan(2.6);
  });

  it('lays out round the boundary where it stands, with its place pinned', async () => {
    const { model, diagram } = shop();
    const result = await tidyContainer(model, diagram, options({ pinGroups: true }));
    expect(result.placements.find((one) => one.id === 'shop')).toMatchObject({ x: 0, y: 700 });
  });

  it('leaves an empty application room for its first containers', async () => {
    const { model, diagram } = shop();
    const empty = { ...diagram, members: (diagram.members ?? []).filter((member) => !CONTAINERS.includes(member.id)) };
    const { boundary } = drawn(model, await tidyContainer(model, empty));
    expect(boundary.width).toBe(620);
    expect(boundary.height).toBe(400);
  });

  it('gives the layers their rows on their own, blocks of one layer together', async () => {
    const { model, diagram } = shop();
    const { boxes } = drawn(model, await layersByCategory(model, diagram));
    const bands = categoryBands(CONTAINERS.map((id) => ({ id, ...boxes.get(id)!, category: model.elements.find((one) => one.id === id)!.category })));
    expect(bands).toHaveLength(3);
  });

  it('gives rows to its own containers only, with another application\'s outside, clear of them', async () => {
    const { model } = shop();
    const theirs = ['feed', 'store', 'relay'];
    const elements = [...model.elements, element('hub', 'application'), ...theirs.map((id) => element(id, 'component', { parentId: 'hub', category: `Hub ${id}` }))];
    // Where an earlier Layers left them: a row each under the application's own.
    const board = laidOut({ id: 'd', kind: 'container', name: 'd', applicationElementId: 'shop',
      placements: elements.filter((one) => one.id !== 'hub').map((one, index) => ({ id: one.id, x: 200, y: index * 200 })) });
    const mixed = { ...model, elements, diagrams: [board] };
    const { boxes, boundary } = drawn(mixed, await layersByCategory(mixed, board));
    const bands = categoryBands(CONTAINERS.map((id) => ({ id, ...boxes.get(id)!, category: elements.find((one) => one.id === id)!.category })));
    expect(bands).toHaveLength(3);
    for (const band of bands) expect(inside(boundary, band.rect)).toBe(true);
    for (const id of theirs) expect(meet(boundary, boxes.get(id)!)).toBe(false);
    const all = [...boxes.values()];
    expect(all.some((one, index) => all.slice(index + 1).some((other) => meet(one, other)))).toBe(false);
  });
});

describe('the size a Tidy takes', () => {
  const crowd = (kind: 'layer7' | 'container', count: number) => {
    const elements = Array.from({ length: count }, (_, index) => element(`e${index}`, 'application'));
    const diagram = laidOut({ id: 'd', kind, name: 'd', placements: elements.map(({ id }) => ({ id, x: 0, y: 0, ...(kind === 'layer7' ? { zone: 'landscape' as const } : {}) })) });
    return { model: { name: 'ACME', elements, relations: [], diagrams: [diagram] } satisfies DesignModel, diagram };
  };

  it.each([['layer7', tidyLayer7], ['container', tidyContainer]] as const)('refuses a %s board past it, and says by how much', async (kind, tidy) => {
    const { model, diagram } = crowd(kind, MAX_TIDY_NODES + 1);
    await expect(tidy(model, diagram)).rejects.toMatchObject({ reason: 'tooLarge', count: MAX_TIDY_NODES + 1, limit: MAX_TIDY_NODES } satisfies Partial<LayoutRefused>);
  });
});

describe('tidyContainer — with its layers placed by the application', () => {
  const places = [
    { name: 'Channels', row: 0 }, { name: 'Services', row: 0 }, { name: 'Data', row: 1 },
    { name: 'Services > Stock', row: 0 }, { name: 'Services > Orders', row: 1 },
  ];
  const placed = () => {
    const { model, diagram } = shop();
    return { diagram, model: { ...model, elements: model.elements.map((one) => (one.id === 'shop' ? { ...one, categories: places } : one)) } };
  };
  const bandsOf = (model: DesignModel, boxes: Map<string, Rect>) => placedBands({ categories: places }, model.elements.filter((one) => one.kind === 'component')
    .map((one) => ({ id: one.id, category: one.category, ...boxes.get(one.id)! })));

  it.each([['Tidy', tidyContainer], ['Layers', layersByCategory]] as const)('%s stands two layers side by side on a third, their blocks in rows', async (_, pass) => {
    const { model, diagram } = placed();
    const { boxes, boundary } = drawn(model, await pass(model, diagram));
    const bands = new Map(bandsOf(model, boxes).map((band) => [band.category, band.rect]));
    expect([...bands.keys()].sort()).toEqual(['Channels', 'Data', 'Orders', 'Services', 'Stock']);
    const [channels, services, data, orders, stock] = ['Channels', 'Services', 'Data', 'Orders', 'Stock'].map((name) => bands.get(name)!);
    expect(channels.x + channels.width).toBeLessThan(services.x);
    expect([channels.y, channels.height]).toEqual([services.y, services.height]);
    expect(data.y).toBeGreaterThan(services.y + services.height);
    // The one with a row to itself is as wide as the two over it.
    expect([data.x, data.x + data.width]).toEqual([channels.x, services.x + services.width]);
    expect(stock.y + stock.height).toBeLessThanOrEqual(orders.y);
    for (const block of [orders, stock]) expect(inside(services, block)).toBe(true);
    for (const band of bands.values()) expect(inside(boundary, band)).toBe(true);
    const all = [...boxes.values()];
    expect(all.some((one, index) => all.slice(index + 1).some((other) => meet(one, other)))).toBe(false);
  });

  it('comes out the same whatever order the members come in, and draws no bands once one was dragged into another', async () => {
    const { model, diagram } = placed();
    const first = drawn(model, await tidyContainer(model, diagram)).boxes;
    const turned = { ...diagram, members: shuffled(diagram.members ?? [], 3) };
    const again = drawn(model, await tidyContainer({ ...model, elements: shuffled(model.elements, 5), diagrams: [turned] }, turned)).boxes;
    expect(new Map([...again].sort())).toEqual(new Map([...first].sort()));
    expect(bandsOf(model, new Map(first).set('web', first.get('files')!))).toEqual([]);
  });
});
