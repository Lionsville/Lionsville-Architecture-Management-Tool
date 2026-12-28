// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import {
  asCategory, blockOf, canMove, categoriesRefusal, draftOf, layerOf, layersCommand, layersOf, movedCategory, placedCategory, placesOf,
  renamedCategory, withCategory, withContainer, withoutCategory, type LayersDraft,
} from './categories';
import type { DesignElement } from './types';

const element = (id: string, extra: Partial<DesignElement> = {}): DesignElement =>
  ({ id, kind: 'component', name: id, parentId: 'app', lifecycle: 'live', isManaged: true, aspects: {}, ...extra });
const app = element('app', {
  kind: 'application', parentId: undefined,
  categories: [{ name: 'API', row: 0 }, { name: 'GraphQL', row: 0 }, { name: 'Data', row: 1 }, { name: 'Data > Raw', row: 1 }, { name: 'Data > Served', row: 0 }],
});
const parts = [
  element('rest', { category: 'API' }), element('graph', { category: 'GraphQL' }),
  element('lake', { category: 'Data > Raw' }), element('mart', { category: 'Data > Served' }), element('odd'),
];
const start = () => draftOf(app, parts);
/** The layers as rows of names, each with its blocks as rows of theirs. */
const picture = (draft: LayersDraft) => {
  const rows = <T extends { row: number }>(items: readonly T[], word: (item: T) => string) =>
    [...new Set(items.map((item) => item.row))].map((row) => items.filter((item) => item.row === row).map(word).join(' + ')).join(' / ');
  return rows(draft.layers, (layer) => (layer.blocks.length > 0 ? `${layer.name}(${rows(layer.blocks, (block) => block.name ?? '-')})` : layer.name || '-'));
};

describe('a category', () => {
  it('is a layer, or a layer and a block with a chevron between, however it is typed', () => {
    expect([layerOf('Serving > Search'), blockOf('Serving > Search')]).toEqual(['Serving', 'Search']);
    expect([layerOf('Serving'), blockOf('Serving')]).toEqual(['Serving', undefined]);
    expect(asCategory(' Serving>Search ')).toBe('Serving > Search');
    expect(asCategory('Serving >')).toBe('Serving');
    // Nothing else splits one: a dash and a dot are part of names.
    expect(layerOf('Read-model · v2')).toBe('Read-model · v2');
  });
});

describe('where the layers stand', () => {
  it('is what the application says, side by side in a row, and its blocks in theirs', () => {
    expect(picture(start())).toBe('API + GraphQL / Data(Served / Raw) / -');
  });

  it('gives what nobody placed a row of its own under the rest, and leaves no row empty', () => {
    const layers = layersOf({ categories: [{ name: 'Data', row: 7 }] }, ['Data', 'Web', 'Data > Raw', undefined]);
    expect(layers.map((layer) => [layer.name, layer.row])).toEqual([['Data', 0], ['Web', 1], ['', 2]]);
    // Those that name the layer and no block are one with no name, under the ones that do.
    expect(layers[0].blocks).toEqual([{ name: 'Raw', category: 'Data > Raw', row: 0 }, { category: 'Data', row: 1 }]);
  });

  it('is kept as it is read', () => {
    const { layers } = start();
    expect(layersOf({ categories: placesOf(layers) }, parts.map((part) => part.category))).toEqual(layers);
  });
});

describe('an application that has not said', () => {
  it('starts from how its containers stand on its board', () => {
    const { categories: _none, ...plain } = app;
    const at = new Map([['rest', { x: 0, y: 300 }], ['graph', { x: 0, y: 100 }], ['lake', { x: 0, y: 600 }], ['mart', { x: 200, y: 600 }]]);
    expect(picture(draftOf(plain, parts, at))).toBe('GraphQL / API / Data(Raw + Served) / -');
    expect(picture(draftOf(plain, parts))).toBe('API / Data(Raw + Served) / GraphQL / -');
  });
});

describe('changing them', () => {
  it('moves a layer over, under, beside and along', () => {
    expect(picture(movedCategory(start(), 'Data', 'up'))).toBe('Data(Served / Raw) / API + GraphQL / -');
    expect(picture(movedCategory(start(), 'GraphQL', 'down'))).toBe('API / GraphQL / Data(Served / Raw) / -');
    expect(picture(movedCategory(start(), 'GraphQL', 'up'))).toBe('GraphQL / API / Data(Served / Raw) / -');
    expect(picture(movedCategory(start(), 'GraphQL', 'left'))).toBe('GraphQL + API / Data(Served / Raw) / -');
    expect(picture(movedCategory(start(), 'Data', 'besideAbove'))).toBe('API + GraphQL + Data(Served / Raw) / -');
    expect(canMove(start(), 'API', 'left')).toBe(false);
    expect(canMove(start(), 'API', 'besideAbove')).toBe(false);
    expect(canMove(start(), 'Data', 'down')).toBe(false);
  });

  it('moves a block in its own layer, and nowhere else', () => {
    expect(picture(movedCategory(start(), 'Data > Raw', 'besideAbove'))).toBe('API + GraphQL / Data(Served + Raw) / -');
    expect(placedCategory(start(), 'Data > Raw', 'API', 'left')).toEqual(start());
  });

  it('puts one on another where it is let go', () => {
    expect(picture(placedCategory(start(), 'Data', 'GraphQL', 'left'))).toBe('API + Data(Served / Raw) + GraphQL / -');
    expect(picture(placedCategory(start(), 'API', 'Data', 'under'))).toBe('GraphQL / Data(Served / Raw) / API / -');
  });

  it('adds a layer under the rest and a block in its layer', () => {
    expect(picture(withCategory(start(), 'Events'))).toBe('API + GraphQL / Data(Served / Raw) / Events / -');
    expect(picture(withCategory(start(), 'Cold', 'Data'))).toBe('API + GraphQL / Data(Served / Raw + Cold) / -');
    expect(picture(withCategory(start(), 'Web > Pages'))).toBe('API + GraphQL / Data(Served / Raw) / Web(Pages) / -');
    expect(withCategory(start(), 'API')).toEqual(start());
    expect(withCategory(start(), ' > ')).toEqual(start());
  });

  it('renames one with its containers and its blocks, joins two, and nests one', () => {
    const renamed = renamedCategory(start(), 'Data', 'Foundation');
    expect(picture(renamed)).toBe('API + GraphQL / Foundation(Served / Raw) / -');
    expect(renamed.said.get('lake')).toBe('Foundation > Raw');
    expect(picture(renamedCategory(start(), 'GraphQL', 'API'))).toBe('API / Data(Served / Raw) / -');
    const nested = renamedCategory(start(), 'GraphQL', 'Data > Graph');
    expect(picture(nested)).toBe('API / Data(Served / Raw + Graph) / -');
    expect(nested.said.get('graph')).toBe('Data > Graph');
  });

  it('takes one away and leaves its containers', () => {
    const without = withoutCategory(start(), 'API');
    expect(picture(without)).toBe('GraphQL / Data(Served / Raw) / -');
    expect(without.said.get('rest')).toBeUndefined();
    expect(withoutCategory(start(), 'Data > Raw').said.get('lake')).toBe('Data');
  });
});

describe('written', () => {
  it('is one step: the layers, and each container that changed', () => {
    const command = layersCommand('app', [app, ...parts], withContainer(renamedCategory(start(), 'API', 'REST'), 'odd', 'REST'));
    expect(command).toMatchObject({ type: 'transaction', commands: [
      { type: 'element.update', id: 'app' },
      { type: 'element.update', id: 'rest', patch: { category: 'REST' } },
      { type: 'element.update', id: 'odd', patch: { category: 'REST' } },
    ] });
  });

  it('is nothing where nothing changed', () => {
    const kept = { ...app, categories: placesOf(start().layers) };
    expect(layersCommand('app', [kept, ...parts], draftOf(kept, parts))).toBeUndefined();
  });

  it('is refused on what has no inside, twice the same, and in no row', () => {
    expect(categoriesRefusal(app)).toBe(false);
    expect(categoriesRefusal({ kind: 'actor', categories: [] })).toBe(true);
    expect(categoriesRefusal({ kind: 'application', categories: [{ name: 'A', row: 0 }, { name: 'A', row: 1 }] })).toBe(true);
    expect(categoriesRefusal({ kind: 'application', categories: [{ name: 'A', row: -1 }] })).toBe(true);
    expect(categoriesRefusal({ kind: 'application', categories: [{ name: 'A>B', row: 0 }] })).toBe(true);
  });
});
