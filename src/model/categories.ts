// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The layers of an application's inside, and the blocks in them (ADR-0053).
 *
 * What a container belongs to is its `category`, as it always was: a layer, or a
 * layer and a block in it said with a chevron, `Serving > Search`. What an
 * application may say beside that is where each stands (`DesignElement.categories`):
 * which row it is in, and in what order in it, so a foundation can have three
 * serving layers side by side on top of it. One nobody placed takes a row of its
 * own under the rest, and an application that says nothing is laid out by its lines.
 */
import { transaction, type Command } from './commands';
import type { CategoryPlace, DesignElement, ElementId } from './types';

const INTO = ' > ';

/** `Serving > Search` is in the layer Serving. */
export function layerOf(category: string): string {
  return category.split('>')[0].trim();
}

/** …and is the block Search of it; nothing for one that names a layer alone. */
export function blockOf(category: string): string | undefined {
  const rest = category.split('>').slice(1).map((one) => one.trim()).filter(Boolean).join(INTO);
  return rest || undefined;
}

export const categoryName = (layer: string, block?: string): string => (block ? `${layer}${INTO}${block}` : layer);

/** One way of writing it, however somebody typed it: `Serving>Search` is `Serving > Search`. */
export const asCategory = (typed: string): string => categoryName(layerOf(typed), blockOf(typed));

export interface BlockPlan {
  /** Absent for the containers that name the layer and no block, where others do. */
  name?: string;
  /** The category its containers say. */
  category: string;
  row: number;
}

export interface LayerPlan {
  /** Empty for the containers that say no category. */
  name: string;
  row: number;
  /** Row by row, left to right in each. Empty where the layer has no blocks. */
  blocks: BlockPlan[];
}

type Owner = Pick<DesignElement, 'categories'>;

/** Whether the application says where its layers stand. */
export const placesLayers = (owner: Owner | undefined): boolean => (owner?.categories?.length ?? 0) > 0;

/**
 * Every layer the application lists or its containers name, row by row and left to
 * right in each, the rows counted from 0 with none left empty.
 */
export function layersOf(owner: Owner | undefined, used: Iterable<string | undefined>): LayerPlan[] {
  const listed = new Map((owner?.categories ?? []).map((place) => [asCategory(place.name), place.row] as const).filter(([name]) => name !== ''));
  const said = [...new Set([...used].map((one) => asCategory(one ?? '')))];
  const extra = said.filter((category) => !listed.has(category)).sort((a, b) => Number(a === '') - Number(b === '') || a.localeCompare(b, 'en'));
  const layers = new Map<string, { row: number; blocks: BlockPlan[]; direct: boolean }>();
  const lastRow = () => Math.max(-1, ...[...layers.values()].map((layer) => layer.row));
  const layer = (name: string, row?: number) => {
    const held = layers.get(name) ?? { row: row ?? lastRow() + 1, blocks: [], direct: false };
    layers.set(name, held);
    return held;
  };
  // The layers first, in the order they were put in; a block says where in its layer it is, and not where that is.
  for (const [category, row] of listed) if (!blockOf(category)) layer(category, row);
  for (const category of [...listed.keys(), ...extra]) {
    const held = layer(layerOf(category));
    const name = blockOf(category);
    if (!name) { held.direct ||= said.includes(category); continue; }
    held.blocks.push({ name, category, row: listed.get(category) ?? Math.max(0, ...held.blocks.map((block) => block.row)) });
  }
  return inRows([...layers].map(([name, { row, blocks, direct }]): LayerPlan => ({
    name, row,
    // Some of its containers name a block and some do not: those are a block with no name, under the rest.
    blocks: inRows(blocks.length > 0 && direct ? [...blocks, { category: name, row: Math.max(...blocks.map((block) => block.row)) + 1 }] : blocks),
  })));
}

/** Where a container's category comes in the reading of an application's inside: its layers from the top, its blocks in each. */
export function categoryOrder(owner: Owner | undefined, used: readonly (string | undefined)[]): (category: string | undefined) => number {
  const all = placesLayers(owner)
    ? layersOf(owner, used).flatMap((layer) => (layer.blocks.length > 0 ? layer.blocks.map((block) => block.category) : [layer.name]))
    : [...new Set(used.map((one) => asCategory(one ?? '')))].sort((a, b) => Number(a === '') - Number(b === '') || a.localeCompare(b, 'en'));
  const at = new Map(all.map((category, index) => [category, index]));
  return (category) => at.get(asCategory(category ?? '')) ?? all.length;
}

/** Sorted by row, in the order they came in each, and the rows counted from 0. */
function inRows<T extends { row: number }>(items: readonly T[]): T[] {
  const rows = [...new Set(items.map((item) => item.row))].sort((a, b) => a - b);
  return rows.flatMap((row, index) => items.filter((item) => item.row === row).map((item) => ({ ...item, row: index })));
}

/** The layers as an application keeps them: the ones with a name, each block after its layer. */
export function placesOf(layers: readonly LayerPlan[]): CategoryPlace[] {
  return layers.filter((layer) => layer.name !== '').flatMap((layer) => [
    { name: layer.name, row: layer.row },
    ...layer.blocks.flatMap((block) => (block.name ? [{ name: block.category, row: block.row }] : [])),
  ]);
}

// --- changing them ------------------------------------------------------------

/** What is being changed: the layers, and which category each container says. Nothing is written until it is asked for. */
export interface LayersDraft {
  layers: LayerPlan[];
  /** Every container of the application, with its category or none. */
  said: ReadonlyMap<ElementId, string | undefined>;
}

/**
 * The application's layers to change. One that has not said where they stand starts from
 * how its containers stand on its board, top to bottom, with the blocks of each side by
 * side: what is changed is what was seen.
 */
export function draftOf(owner: DesignElement, elements: readonly DesignElement[], standing: ReadonlyMap<ElementId, { x: number; y: number }> = new Map()): LayersDraft {
  const said = new Map(elements.filter((element) => element.kind === 'component' && element.parentId === owner.id)
    .map((element) => [element.id, element.category ? asCategory(element.category) : undefined] as const));
  return { said, layers: layersOf(placesLayers(owner) ? owner : { categories: asTheyStand(said, standing) }, said.values()) };
}

function asTheyStand(said: LayersDraft['said'], standing: ReadonlyMap<ElementId, { x: number; y: number }>): CategoryPlace[] {
  const middle = (within: (category: string) => boolean, axis: 'x' | 'y') => {
    const at = [...said].flatMap(([id, category]) => (category !== undefined && within(category) ? standing.get(id)?.[axis] ?? [] : []));
    return at.length > 0 ? at.reduce((sum, one) => sum + one, 0) / at.length : Infinity;
  };
  const inOrder = (names: Iterable<string>, middleOf: (name: string) => number) => [...new Set(names)].map((name) => ({ name, at: middleOf(name) }))
    .sort((a, b) => (a.at === b.at ? a.name.localeCompare(b.name, 'en') : a.at - b.at)).map(({ name }) => name);
  const categories = [...said.values()].filter((one): one is string => one !== undefined);
  const layers = inOrder(categories.map(layerOf), (layer) => middle((one) => layerOf(one) === layer, 'y'));
  const blocks = inOrder(categories.filter(blockOf), (block) => middle((one) => one === block, 'x'));
  return [...layers.map((name, row) => ({ name, row })), ...blocks.map((name) => ({ name, row: 0 }))];
}

/** The draft with other containers, or other places: read again, so a block that got its first loose container has its row. */
const again = (layers: readonly LayerPlan[], said: LayersDraft['said'], added: readonly CategoryPlace[] = []): LayersDraft =>
  ({ said, layers: layersOf({ categories: [...placesOf(layers), ...added] }, said.values()) });

const plainName = (typed: string): string => typed.replace(/>/gu, ' ').replace(/\s+/gu, ' ').trim();

const names = (draft: LayersDraft): Set<string> => new Set(draft.layers.flatMap((layer) => [layer.name, ...layer.blocks.map((block) => block.category)]));

/** What a typed name comes to: under a layer it is a block of it; on its own it is a layer, or with a chevron a block of the one before it. */
const typedCategory = (typed: string, layer?: string): string =>
  (layer === undefined ? asCategory(typed) : plainName(typed) && categoryName(layer, plainName(typed)));

/** A new layer under the rest, or a new block in the last row of its layer. The draft as it was where the name is taken or empty. */
export function withCategory(draft: LayersDraft, typed: string, layer?: string): LayersDraft {
  const category = typedCategory(typed, layer);
  if (!layerOf(category) || names(draft).has(category)) return draft;
  const parent = draft.layers.find((one) => one.name === layerOf(category));
  const below = Math.max(-1, ...draft.layers.filter((one) => one.name !== '').map((one) => one.row)) + 1;
  const added = [
    ...(parent ? [] : [{ name: layerOf(category), row: below }]),
    ...(blockOf(category) ? [{ name: category, row: Math.max(0, ...(parent?.blocks ?? []).filter((block) => block.name).map((block) => block.row)) }] : []),
  ];
  return again(draft.layers, draft.said, added);
}

/**
 * Another name for a layer, its blocks with it, or for a block. Taking a name that is
 * there joins the two; a layer with no blocks named `Serving > Search` becomes that block.
 */
export function renamedCategory(draft: LayersDraft, category: string, typed: string): LayersDraft {
  const isLayer = !blockOf(category);
  const whole = isLayer && !draft.layers.find((one) => one.name === category)?.blocks.length;
  const name = isLayer && !whole ? plainName(typed) : typedCategory(typed, isLayer ? undefined : layerOf(category));
  if (!layerOf(name)) return draft;
  const to = (one: string) => {
    if (one === category) return name;
    return isLayer && layerOf(one) === category ? categoryName(name, blockOf(one)) : one;
  };
  const taken = new Set<string>();
  const listed = placesOf(draft.layers);
  // One that goes into another layer comes after what is there.
  const nested = isLayer && blockOf(name) !== undefined;
  const inOrder = nested ? [...listed.filter((place) => place.name !== category), ...listed.filter((place) => place.name === category)] : listed;
  const places = inOrder.map((place) => {
    const next = to(place.name);
    // Into another layer, it stands in that one's last row and not in the row it had among the layers.
    const moved = nested && place.name === category;
    return { name: next, row: moved ? Math.max(0, ...(draft.layers.find((one) => one.name === layerOf(next))?.blocks ?? []).map((block) => block.row)) : place.row };
  }).filter(({ name: one }) => !taken.has(one) && taken.add(one));
  const said = new Map([...draft.said].map(([id, one]) => [id, one === undefined ? undefined : to(one)]));
  return { said, layers: layersOf({ categories: places }, said.values()) };
}

/** A layer taken away leaves its containers with no category; a block leaves them in its layer. */
export function withoutCategory(draft: LayersDraft, category: string): LayersDraft {
  const isLayer = !blockOf(category);
  const gone = (one: string) => (isLayer ? layerOf(one) === category : one === category);
  const said = new Map([...draft.said].map(([id, one]) => [id, one !== undefined && gone(one) ? (isLayer ? undefined : layerOf(category)) : one]));
  return { said, layers: layersOf({ categories: placesOf(draft.layers).filter((place) => !gone(place.name)) }, said.values()) };
}

export function withContainer(draft: LayersDraft, id: ElementId, category: string | undefined): LayersDraft {
  return again(draft.layers, new Map(draft.said).set(id, category));
}

/** Where a layer or a block goes among its own: a row up or down, beside the row over or under it, or along its row. */
export type CategoryMove = 'up' | 'down' | 'besideAbove' | 'besideBelow' | 'left' | 'right';

/** Where one of these stands among the rest, as rows of names. */
function siblingRows(draft: LayersDraft, category: string): string[][] {
  const layer = blockOf(category) ? draft.layers.find((one) => one.name === layerOf(category)) : undefined;
  const items = layer ? layer.blocks.flatMap((block) => (block.name ? [{ id: block.category, row: block.row }] : []))
    : draft.layers.flatMap((one) => (one.name ? [{ id: one.name, row: one.row }] : []));
  return [...new Set(items.map((item) => item.row))].map((row) => items.filter((item) => item.row === row).map((item) => item.id));
}

/** The rows after the move, or nothing where there is no such place to go to. */
function movedRows(rows: string[][], id: string, move: CategoryMove): string[][] | undefined {
  const at = rows.findIndex((row) => row.includes(id));
  if (at < 0) return undefined;
  const row = rows[at];
  const alone = row.length === 1;
  const without = rows.map((one) => one.filter((other) => other !== id));
  const swapped = (list: readonly string[], a: number, b: number) => list.map((one, index) => (index === a ? list[b] : index === b ? list[a] : one));
  const col = row.indexOf(id);
  switch (move) {
    case 'left': return col === 0 ? undefined : rows.map((one, index) => (index === at ? swapped(one, col, col - 1) : one));
    case 'right': return col === row.length - 1 ? undefined : rows.map((one, index) => (index === at ? swapped(one, col, col + 1) : one));
    case 'besideAbove': case 'besideBelow': {
      const to = at + (move === 'besideAbove' ? -1 : 1);
      if (!rows[to]) return undefined;
      return without.map((one, index) => (index === to ? [...one, id] : one)).filter((one) => one.length > 0);
    }
    case 'up': case 'down': {
      if (alone && !rows[at + (move === 'up' ? -1 : 1)]) return undefined;
      // Out of a row it shares, it takes one of its own right over or under it.
      const kept = alone ? without.filter((one) => one.length > 0) : without;
      const to = alone ? at + (move === 'up' ? -1 : 1) : at + (move === 'up' ? 0 : 1);
      return [...kept.slice(0, to), [id], ...kept.slice(to)];
    }
  }
}

export const canMove = (draft: LayersDraft, category: string, move: CategoryMove): boolean =>
  movedRows(siblingRows(draft, category), category, move) !== undefined;

export function movedCategory(draft: LayersDraft, category: string, move: CategoryMove): LayersDraft {
  return withRows(draft, category, movedRows(siblingRows(draft, category), category, move));
}

/** A layer or a block put on another of its own kind, before or after it in its row, or in a row over or under that one. */
export function placedCategory(draft: LayersDraft, category: string, on: string, side: 'left' | 'right' | 'over' | 'under'): LayersDraft {
  if (category === on || layerKey(category) !== layerKey(on)) return draft;
  const rows = siblingRows(draft, category).map((row) => row.filter((one) => one !== category)).filter((row) => row.length > 0);
  const at = rows.findIndex((row) => row.includes(on));
  if (at < 0) return draft;
  if (side === 'over' || side === 'under') return withRows(draft, category, [...rows.slice(0, at + (side === 'under' ? 1 : 0)), [category], ...rows.slice(at + (side === 'under' ? 1 : 0))]);
  const col = rows[at].indexOf(on) + (side === 'right' ? 1 : 0);
  return withRows(draft, category, rows.map((row, index) => (index === at ? [...row.slice(0, col), category, ...row.slice(col)] : row)));
}

/** Layers stand among layers, and a block among its layer's. */
const layerKey = (category: string) => (blockOf(category) ? layerOf(category) : '');

function withRows(draft: LayersDraft, category: string, rows: string[][] | undefined): LayersDraft {
  if (!rows) return draft;
  const placed = rows.flatMap((row, at) => row.map((name) => ({ name, row: at })));
  const inside = blockOf(category) ? layerOf(category) : undefined;
  const others = placesOf(draft.layers).filter((place) => (inside === undefined ? blockOf(place.name) : !blockOf(place.name) || layerOf(place.name) !== inside));
  return { said: draft.said, layers: layersOf({ categories: [...placed, ...others] }, draft.said.values()) };
}

/** The draft written: the application's layers and every container whose category changed, as one step. Nothing where nothing changed. */
export function layersCommand(ownerId: ElementId, elements: readonly DesignElement[], draft: LayersDraft): Command | undefined {
  const owner = elements.find((element) => element.id === ownerId);
  if (!owner) return undefined;
  const places = placesOf(draft.layers);
  const was = owner.categories ?? [];
  const same = places.length === was.length && places.every((place, at) => place.name === was[at].name && place.row === was[at].row);
  const commands: Command[] = same ? [] : [{ type: 'element.update', id: owner.id, patch: { categories: places.length > 0 ? places : undefined } }];
  for (const element of elements) {
    if (!draft.said.has(element.id)) continue;
    const category = draft.said.get(element.id);
    if ((element.category ? asCategory(element.category) : undefined) !== category) commands.push({ type: 'element.update', id: element.id, patch: { category } });
  }
  return commands.length > 0 ? transaction(commands) : undefined;
}

/** Whether what an element says of its layers cannot be: on what has no inside, twice the same, or in no row. */
export function categoriesRefusal(element: Pick<DesignElement, 'kind' | 'categories'>): boolean {
  const { categories } = element;
  if (categories === undefined) return false;
  if (element.kind !== 'application' && element.kind !== 'component') return true;
  return new Set(categories.map((place) => place.name)).size !== categories.length
    || categories.some(({ name, row }) => name !== asCategory(name) || name === '' || !Number.isInteger(row) || row < 0);
}
