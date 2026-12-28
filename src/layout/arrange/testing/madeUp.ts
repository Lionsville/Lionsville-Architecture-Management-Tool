// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Boards to arrange, made up, and what the tests of this folder ask of an answer. */
import type { ArrangeBox, ArrangeInput, ArrangeLink, Arrangement, Frame } from '../types';

/** The same numbers every time: a test that fails is a change and not a draw. */
export function drawing(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** So many boxes, linked mostly onwards and mostly nearby, with a few that everybody talks to; in clusters where asked. */
export function madeUp(count: number, links: number, clusters = 0, seed = 1): ArrangeInput {
  const next = drawing(seed);
  const name = (index: number) => `n${String(index).padStart(4, '0')}`;
  const boxes: ArrangeBox[] = Array.from({ length: count }, (_, index) => ({
    id: name(index), width: 200, height: 120,
    ...(clusters > 0 && next() < 0.85 ? { cluster: `c${Math.min(clusters - 1, Math.floor((index / count) * clusters + next() * 0.8))}` } : {}),
  }));
  const made: ArrangeLink[] = [];
  for (let index = 0; index < links; index += 1) {
    const from = Math.floor(next() * count);
    const to = next() < 0.1 ? Math.floor(next() * 3) : Math.min(count - 1, from + 1 + Math.floor(next() * Math.max(3, count / 5)));
    if (from !== to) made.push({ id: `l${index}`, source: name(Math.min(from, to)), target: name(Math.max(from, to)) });
  }
  const used = [...new Set(boxes.flatMap((box) => box.cluster ?? []))];
  return { boxes, links: made, clusters: used.map((id) => ({ id, padding: { top: 36, right: 20, bottom: 20, left: 20 } })) };
}

export function framesOf(input: ArrangeInput, laid: Arrangement): Map<string, Frame> {
  return new Map(input.boxes.map(({ id, width, height }) => {
    const spot = laid.boxes.get(id);
    if (!spot) throw new Error(`${id} was not placed`);
    return [id, { ...spot, width, height }];
  }));
}

export const meet = (a: Frame, b: Frame, by = 0) =>
  a.x < b.x + b.width + by && b.x < a.x + a.width + by && a.y < b.y + b.height + by && b.y < a.y + a.height + by;

export const holds = (outer: Frame, inner: Frame) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** Every pair of these that stand closer than `by`, by name. */
export function tooClose(frames: ReadonlyMap<string, Frame>, by: number): string[] {
  const all = [...frames];
  return all.flatMap(([id, frame], index) => all.slice(index + 1).filter(([, other]) => meet(frame, other, by)).map(([other]) => `${id} ${other}`));
}

/** How much of the drawing its boxes cover. */
export function covered(input: ArrangeInput, laid: Arrangement): number {
  return input.boxes.reduce((sum, box) => sum + box.width * box.height, 0) / (laid.width * laid.height);
}

export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const next = drawing(seed);
  return items.map((item) => [next(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
}
