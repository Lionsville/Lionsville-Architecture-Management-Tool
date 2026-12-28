// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { cornerAt, type Path } from './paths';

/**
 * Which of two runs beside each other is the upper or left one.
 *
 * Two runs the search put on different tracks keep that order: it counted what
 * crosses there. Two on one track have none yet, and the right one is told by where
 * the lines part: the one that turns off to the left has to lie left. Where they
 * turn off together the question goes on along the next run they share, so a bundle
 * keeps its order round every corner.
 */

/** The low end of a run (its top, or its left) or the high one. */
type End = -1 | 1;

/** A bundle this long is not one; it stops a walk that would never end. */
const DEEPEST = 64;

/** Which neighbour of run `k` stands at `end`, and where along the run. */
function endOf(path: Path, k: number, end: End): { next: number; along: number } {
  const before = cornerAt(path, k - 1, path.track);
  const after = cornerAt(path, k + 1, path.track);
  const beforeIsLow = before <= after;
  const next = beforeIsLow === (end === -1) ? k - 1 : k + 1;
  return { next, along: next < k ? before : after };
}

/** Which way the line turns off run `k` onto `next`: 0 where it ends there at its box. */
function turnOnto(path: Path, k: number, next: number): number {
  if (next < 0 || next >= path.track.length) return 0;
  const beyond = cornerAt(path, next + (next - k), path.track);
  return Math.sign(beyond - path.track[k]!);
}

/**
 * -1 when `b` belongs before `a` (above it, or left of it), 1 when after, 0 when the
 * lines never part toward this end.
 */
function partedAt(a: Path, i: number, b: Path, j: number, end: End, depth: number): number {
  const endA = endOf(a, i, end);
  const endB = endOf(b, j, end);
  const turnA = turnOnto(a, i, endA.next);
  const turnB = turnOnto(b, j, endB.next);
  if (endA.along !== endB.along) {
    const firstIsB = (endB.along - endA.along) * end < 0;
    return firstIsB ? turnB : -turnA;
  }
  if (turnA !== turnB) return Math.sign(turnB - turnA);
  if (turnA === 0 || depth > DEEPEST) return 0;
  const onward = partedAt(a, endA.next, b, endB.next, turnA as End, depth + 1);
  return onward * -end * turnA;
}

/** The handedness two lines that never part are given, carried round their corners so that they do not cross either. */
function sideBySide(a: Path, i: number): number {
  let sign = 1;
  for (let k = 0; k < i; k++) {
    const back = Math.sign(cornerAt(a, k - 1, a.track) - a.track[k + 1]!) || 1;
    const end: End = back < 0 ? 1 : -1;
    sign *= -end * (turnOnto(a, k, k + 1) || 1);
  }
  return sign;
}

/** Orders run `i` of `a` against run `j` of `b`: negative when `a` comes first. */
export function orderOf(a: Path, i: number, b: Path, j: number): number {
  const apart = a.track[i]! - b.track[j]!;
  if (Math.abs(apart) > 0.01) return apart;
  // Asked the same way round whoever asks, so that every run the two share gets one answer.
  if (a.id > b.id) return -orderOf(b, j, a, i);
  const startEnd: End = cornerAt(a, i - 1, a.track) <= cornerAt(a, i + 1, a.track) ? -1 : 1;
  const parted = partedAt(a, i, b, j, startEnd, 0) || partedAt(a, i, b, j, -startEnd as End, 0);
  return -(parted || sideBySide(a, i));
}
