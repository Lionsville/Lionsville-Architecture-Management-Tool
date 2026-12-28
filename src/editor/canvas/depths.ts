// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * When a zoom is heading for another depth (ADR-0053): close on a card that has a view
 * under it, or far out of an inner view. The sums only, in the pane's pixels;
 * {@link ./DepthHint} suggests the view, and only a press opens it ({@link ../levels}).
 */
import type { Point, Rect } from '../../model/types';

type Viewport = Point & { zoom: number };
type Size = { width: number; height: number };

/** The part of the pane, either way, a card fills when it is what is being looked at. */
const CLOSE_AT = 0.35;
/** A pane so large that no card fills it: from here in, a card is looked at whatever it fills. */
const CLOSE_FROM = 2;
/** What is left of an inner view, both ways, when it has become a thing among others. */
const FAR_AT = 0.4;
/** Where the card just left stands on the view above: this part of the pane, and never larger than life. */
const LANDS_AT = 0.3;
const LANDS_FROM = 1.2;

const onScreen = (rect: Rect, at: Viewport): Rect =>
  ({ x: rect.x * at.zoom + at.x, y: rect.y * at.zoom + at.y, width: rect.width * at.zoom, height: rect.height * at.zoom });

/** The card being looked at from close by: the one in the middle of the pane, once it takes a good part of it. */
export function closeUpOn<T extends { id: string; rect: Rect }>(cards: readonly T[], viewport: Viewport, pane: Size): T | undefined {
  if (!(pane.width > 0) || !(pane.height > 0)) return undefined;
  const at = { x: pane.width / 2, y: pane.height / 2 };
  return cards.find((card) => {
    const box = onScreen(card.rect, viewport);
    if (at.x < box.x || at.x > box.x + box.width || at.y < box.y || at.y > box.y + box.height) return false;
    return viewport.zoom >= CLOSE_FROM || box.width >= pane.width * CLOSE_AT || box.height >= pane.height * CLOSE_AT;
  });
}

/** Whether all of an inner view has become small in its pane. */
export function farFrom(bounds: Rect | undefined, viewport: Viewport, pane: Size): boolean {
  if (!bounds || !(pane.width > 0) || !(pane.height > 0)) return false;
  const box = onScreen(bounds, viewport);
  return box.width < pane.width * FAR_AT && box.height < pane.height * FAR_AT;
}

/** Where the view above stands when one comes out of a card on it: the card in the middle, with what is around it. */
export function landingOn(card: Rect, pane: Size): Viewport {
  const zoom = Math.min(LANDS_FROM, (pane.width * LANDS_AT) / card.width, (pane.height * LANDS_AT) / card.height);
  return { zoom, x: pane.width / 2 - (card.x + card.width / 2) * zoom, y: pane.height / 2 - (card.y + card.height / 2) * zoom };
}
