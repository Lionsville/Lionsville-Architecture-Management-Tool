// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A dense container diagram in layers: a row per category, in the order they already
 * stand from top to bottom, which is how such a diagram can be read at all. Pure: the
 * caller lands the moves as one step and routes the lines after.
 */
import { asCategory, layerOf, layersOf } from '../model/categories';
import { unionRects } from '../model/placement';
import type { DesignElement, Rect } from '../model/types';

export type CategoryBox = Rect & { readonly id: string; readonly category?: string };
export type CategoryMove = { readonly id: string; readonly x: number; readonly y: number };
/** `placed`: somebody said where it stands, so its name is over what it holds, and its blocks are drawn in it. */
export type CategoryBand = { readonly category: string; readonly rect: Rect; readonly placed?: 'layer' | 'block' };

/** Room at the head of a row for the category's name. */
export const LAYER_NAME_ROOM = 168;
/** Room over what is in a layer that somebody placed, and in a block of one, for its name; and round the rest of it. */
export const PLACED_PAD = { layer: { top: 44, right: 14, bottom: 14, left: 14 }, block: { top: 36, right: 10, bottom: 10, left: 10 } } as const;
/** What two layers side by side are drawn apart, each taking its half of the rest of the room between them. */
const PLACED_APART = 16;

const COLUMN_GAP = 28;
const ROW_GAP = 96;
const PADDING = 12;

/** The rows, by category: the ones with no category go last, under the empty name. */
function rowsOf(boxes: readonly CategoryBox[]): CategoryBox[][] {
  const rows = new Map<string, CategoryBox[]>();
  for (const box of boxes) {
    const key = asCategory(box.category ?? '');
    rows.set(key, [...(rows.get(key) ?? []), box]);
  }
  const middle = (row: readonly CategoryBox[]) => row.reduce((sum, box) => sum + box.y, 0) / row.length;
  // The blocks of one layer stay together, so its band is one.
  const layers = new Map<string, CategoryBox[]>();
  for (const [key, row] of rows) layers.set(layerOf(key), [...(layers.get(layerOf(key)) ?? []), ...row]);
  const layer = (key: string) => middle(layers.get(layerOf(key)) ?? []);
  return [...rows.entries()]
    .sort(([a, one], [b, other]) => Number(a === '') - Number(b === '') || layer(a) - layer(b)
      || layerOf(a).localeCompare(layerOf(b)) || middle(one) - middle(other) || a.localeCompare(b))
    .map(([, row]) => [...row].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id)));
}

export function categoryLayerMoves(boxes: readonly CategoryBox[]): CategoryMove[] {
  if (boxes.length === 0) return [];
  const left = Math.min(...boxes.map((box) => box.x));
  let y = Math.min(...boxes.map((box) => box.y));
  const moves: CategoryMove[] = [];
  for (const row of rowsOf(boxes)) {
    let x = left + LAYER_NAME_ROOM;
    for (const box of row) {
      moves.push({ id: box.id, x, y });
      x += box.width + COLUMN_GAP;
    }
    y += Math.max(...row.map((box) => box.height)) + ROW_GAP;
  }
  return moves;
}

/**
 * The bands to draw around layers that stand as rows: nothing while two layers
 * share a height, as a band there would say something the drawing does not. Derived,
 * so a person who drags a box out of its row sees the bands go and nothing is kept.
 */
export function categoryBands(boxes: readonly CategoryBox[]): CategoryBand[] {
  const named = boxes.filter((box) => box.category?.trim());
  if (named.length < boxes.length || boxes.length === 0) return [];
  // By layer: the blocks of one stand side by side in it, and their names are its members' own.
  const rows = rowsOf(boxes.map((box) => ({ ...box, category: layerOf(box.category ?? '') })));
  if (rows.length < 2) return [];
  const bands = rows.map((row) => {
    const top = Math.min(...row.map((box) => box.y));
    const bottom = Math.max(...row.map((box) => box.y + box.height));
    return { category: row[0]?.category?.trim() ?? '', top, bottom };
  });
  const sorted = [...bands].sort((a, b) => a.top - b.top);
  if (sorted.some((band, index) => index > 0 && band.top < (sorted[index - 1]?.bottom ?? 0))) return [];
  const left = Math.min(...boxes.map((box) => box.x)) - LAYER_NAME_ROOM + PADDING / 2;
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + PADDING;
  return bands.map((band) => ({
    category: band.category,
    rect: { x: left, y: band.top - PADDING, width: right - left, height: band.bottom - band.top + PADDING * 2 },
  }));
}

type Pad = { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
const grown = ({ x, y, width, height }: Rect, pad: Pad): Rect => ({ x: x - pad.left, y: y - pad.top, width: width + pad.left + pad.right, height: height + pad.top + pad.bottom });
const meet = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The layers an application placed (`model/categories.ts`), as they are drawn: a row
 * takes the whole width, shared by the layers in it, with the blocks of each inside.
 * Nothing where the containers do not stand that way, as {@link categoryBands}: before
 * the board is laid out by its layers, or once somebody dragged one into another.
 */
export function placedBands(owner: Pick<DesignElement, 'categories'>, boxes: readonly CategoryBox[]): CategoryBand[] {
  const held = layersOf(owner, boxes.map((box) => box.category)).flatMap((layer) => {
    const own = boxes.filter((box) => layerOf(box.category ?? '') === layer.name);
    const blocks = layer.blocks.flatMap((block) => {
      const rect = unionRects(own.filter((box) => asCategory(box.category ?? '') === block.category));
      return rect ? [{ category: block.name ?? '', rect: grown(rect, PLACED_PAD.block) }] : [];
    });
    const rect = unionRects(blocks.length > 0 ? blocks.map((block) => block.rect) : own);
    return rect ? [{ name: layer.name, row: layer.row, blocks, rect: grown(rect, PLACED_PAD.layer), own }] : [];
  });
  const crossing = (rects: readonly Rect[]) => rects.some((one, at) => rects.slice(at + 1).some((other) => meet(one, other)));
  if (held.length === 0 || crossing(held.map((layer) => layer.rect)) || held.some((layer) => crossing(layer.blocks.map((block) => block.rect)))) return [];
  const rows = [...new Set(held.map((layer) => layer.row))].map((row) => held.filter((layer) => layer.row === row).sort((a, b) => a.rect.x - b.rect.x));
  const spans = rows.map((row) => ({ top: Math.min(...row.map(({ rect }) => rect.y)), bottom: Math.max(...row.map(({ rect }) => rect.y + rect.height)) }));
  if (spans.some((span, at) => at > 0 && span.top < spans[at - 1].bottom)) return [];
  const left = Math.min(...held.map(({ rect }) => rect.x));
  const right = Math.max(...held.map(({ rect }) => rect.x + rect.width));
  return rows.flatMap((row, at) => row.flatMap((layer, index): CategoryBand[] => {
    const halfway = (a: Rect, b: Rect) => (a.x + a.width + b.x) / 2;
    const from = index === 0 ? left : halfway(row[index - 1].rect, layer.rect) + PLACED_APART / 2;
    const to = index === row.length - 1 ? right : halfway(layer.rect, row[index + 1].rect) - PLACED_APART / 2;
    // What says no category stands under the layers and is none.
    if (layer.name === '') return [];
    return [
      { category: layer.name, placed: 'layer', rect: { x: from, y: spans[at].top, width: to - from, height: spans[at].bottom - spans[at].top } },
      ...layer.blocks.flatMap(({ category, rect }): CategoryBand[] => (category ? [{ category, rect, placed: 'block' }] : [])),
    ];
  }));
}
