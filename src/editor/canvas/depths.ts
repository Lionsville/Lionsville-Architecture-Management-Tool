// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Zooming from one depth into the next (ADR-0053): on into a card that has a view under
 * it goes in, and out past the whole of an inner view comes back out. The sums only, in
 * the pane's pixels; {@link ./ZoomThrough} listens and {@link ../SolutionDesignEditor} goes.
 */
import type { Point, Rect } from '../../model/types';

type Viewport = Point & { zoom: number };
type Size = { width: number; height: number };

/** The part of the pane, either way, a card fills when its name is no longer what is being looked at. */
const ENTERS_AT = 0.6;
/** A pane so large that no card fills it: from here in, a card is entered whatever it fills. */
const ENTERS_FROM = 3;
/** What is left of an inner view, both ways, when it has become a thing among others. */
const LEAVES_AT = 0.4;
/** Where the card just left stands on the view above: this part of the pane, and never larger than life. */
const LANDS_AT = 0.3;
const LANDS_FROM = 1.2;

const onScreen = (rect: Rect, at: Viewport): Rect =>
  ({ x: rect.x * at.zoom + at.x, y: rect.y * at.zoom + at.y, width: rect.width * at.zoom, height: rect.height * at.zoom });

/** The card this viewport has gone into: the one under `at`, once it takes most of the pane. */
export function entered<T extends { id: string; rect: Rect }>(cards: readonly T[], viewport: Viewport, pane: Size, at: Point): T | undefined {
  if (!(pane.width > 0) || !(pane.height > 0)) return undefined;
  return cards.find((card) => {
    const box = onScreen(card.rect, viewport);
    if (at.x < box.x || at.x > box.x + box.width || at.y < box.y || at.y > box.y + box.height) return false;
    return viewport.zoom >= ENTERS_FROM || box.width >= pane.width * ENTERS_AT || box.height >= pane.height * ENTERS_AT;
  });
}

/** Whether all of an inner view has become small in its pane. */
export function left(bounds: Rect | undefined, viewport: Viewport, pane: Size): boolean {
  if (!bounds || !(pane.width > 0) || !(pane.height > 0)) return false;
  const box = onScreen(bounds, viewport);
  return box.width < pane.width * LEAVES_AT && box.height < pane.height * LEAVES_AT;
}

/** Where the view above stands when one comes out of a card on it: the card in the middle, with what is around it. */
export function landingOn(card: Rect, pane: Size): Viewport {
  const zoom = Math.min(LANDS_FROM, (pane.width * LANDS_AT) / card.width, (pane.height * LANDS_AT) / card.height);
  return { zoom, x: pane.width / 2 - (card.x + card.width / 2) * zoom, y: pane.height / 2 - (card.y + card.height / 2) * zoom };
}

/** One gesture goes one level: a trackpad's wheel runs on after the fingers stop, and is dropped until it has. */
export const GESTURE_GAP_MS = 220;

export class OneLevelAGesture {
  private last = Number.NEGATIVE_INFINITY;
  private went = false;

  /** Told of every zoom event; true when the gesture it belongs to has already gone a level. */
  spent(now: number): boolean {
    if (now - this.last > GESTURE_GAP_MS) this.went = false;
    this.last = now;
    return this.went;
  }

  go(): void {
    this.went = true;
  }
}
