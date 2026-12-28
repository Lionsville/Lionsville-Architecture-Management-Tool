// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The board a landscape's Tidy leaves behind, and the bands that hold on it. */
import type { Geometry, ResizableZone } from '../model/types';
import { canvasRect, clampCanvasSize, zoneSizes, type BoardGeometry } from '../model/zones';

/**
 * What a layout pass reads off a view's geometry: the board, the bands, and
 * the group boxes it re-hugs. Not the node positions — those arrive as
 * placements, because a pass is given the board it is laying out.
 */
export type BoardLayout = BoardGeometry & Pick<Geometry, 'groups'>;

/**
 * The board Tidy settles on: what its content needs, down to the smallest board
 * there is. It used to stop at the default board, which left one application in
 * the middle of 1680 × 1040 of nothing.
 */
function tidyCanvas(needed: { width: number; height: number }): { width: number; height: number } {
  return clampCanvasSize({ width: Math.ceil(needed.width), height: Math.ceil(needed.height) });
}

/**
 * Round guard for {@link settleBoard}, derived rather than tuned.
 *
 * A round closes the gap to the fixed point by the band fraction of the axis,
 * and BOTH bands on an axis scale with the board: 0.35 + 0.35 = 0.70 of the
 * height, 0.34 + 0.34 = 0.68 of the width (`ZONE_MAX_FRACTION`). Height is
 * the least favourable. Its largest possible descent is the ceiling down to
 * the floor, 3200 − 520 = 2680 (`CANVAS_SIZE_LIMITS`), so the geometric phase
 * needs 0.70^n × 2680 < 1 → n = 23.
 *
 * Then it stops being geometric: each band is `Math.round`ed, injecting up to
 * 1px of error per round, so contraction stalls around 1/(1 − 0.70) ≈ 3.3px.
 * Past that the sequence is monotone and integer-stepped, so it loses at least
 * 1px a round — a tail of ~4. Worst case 27; 32 keeps a margin, and a round is
 * arithmetic over numbers already computed (no re-layout), so the margin is
 * free.
 *
 * That bound holds only while `neededFor` is monotone in the band sizes, which
 * both real callers are (content bounds plus band sizes). A non-monotone one
 * can cycle forever and NO cap bounds it — which is what `settled` is for. Six
 * rounds used to be the cap, and exiting on it is what let a pinned board come
 * back 3px high and move again on the next press.
 *
 * The arithmetic above is re-derived from `CANVAS_SIZE_LIMITS` and the band
 * fractions by "the round cap clears the worst descent the limits allow" in
 * tidy.test.ts, so widening the board or deepening a band fails that test
 * instead of quietly outgrowing this number. Exported for it.
 */
export const SETTLE_ROUNDS = 32;

/**
 * The board Tidy settles on, together with the band sizes that hold on it.
 *
 * Since band maxima became fractions of the board (flexible board, 2026-08) the
 * two depend on each other: the board has to be wide enough for the bands, and
 * the bands are only as wide as the board allows. Measuring the content against
 * the PRE-Tidy board therefore settled somewhere else every press — a 4800×3200
 * board with `management.size` 1100 walked 1741.5 → 1120 → 1040 over three
 * presses of the one button people press most.
 *
 * So iterate to the fixed point instead. `neededFor` states what the content
 * needs given a set of band sizes, and each round re-reads the bands from the
 * board the previous round produced. The map is monotone (a band is
 * `min(stored, fraction × board)`) and bounded by the canvas limits, so the
 * sequence converges from either side; the round cap is a guard, not the
 * expected exit. The returned sizes are always the ones effective on the
 * returned canvas, so callers can't mix bands from two different boards.
 *
 * `settled` says WHICH exit was taken, because the two are otherwise
 * indistinguishable from the outside and that is how a too-low cap survived a
 * fix, a review and a hand reproduction: a board that stopped one round short
 * looks exactly like a board that converged, and only shows itself as movement
 * on the next press. False means the loop ran out with the board still moving —
 * the returned canvas is the last iterate, not a fixed point, and Tidy will
 * move again. Exported so the guarantee is testable directly, cap and all.
 *
 * No caller reads `settled`, deliberately: every board that reaches a user has a
 * monotone `neededFor` that the derived cap covers, so branching on it would mean
 * handling a case they cannot reach, and a customer-facing warning about layout
 * internals helps nobody. It is log-and-test only — a discarded `settled` at a
 * call site is not an oversight. What callers do owe is `path`: the warning is the
 * only trace this leaves in a browser, and it has to say which board it was.
 */
export function settleBoard(
  neededFor: (sizes: Record<ResizableZone, number>) => { width: number; height: number },
  geometry: BoardLayout | undefined,
  path: string,
): {
  canvas: { width: number; height: number };
  sizes: Record<ResizableZone, number>;
  settled: boolean;
} {
  const bandsOn = (canvas: { width: number; height: number }) =>
    zoneSizes({ ...(geometry ?? {}), canvas });
  const roundFrom = (canvas: { width: number; height: number }) =>
    tidyCanvas(neededFor(bandsOn(canvas)));
  const board = canvasRect(geometry);
  let canvas = { width: board.width, height: board.height };
  let settled = false;
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    const next = roundFrom(canvas);
    if (next.width === canvas.width && next.height === canvas.height) {
      settled = true;
      break;
    }
    canvas = next;
  }
  // The loop only ever compares an iterate against the one BEFORE it, so the
  // board the last round produced has nothing after it to prove it stands still:
  // a board that lands exactly on its fixed point as the budget runs out leaves
  // the loop looking unsettled. One more application decides it, and without
  // this a converged board warns that Tidy will move it again when it will not.
  if (!settled) {
    const next = roundFrom(canvas);
    settled = next.width === canvas.width && next.height === canvas.height;
  }
  if (!settled) {
    console.warn(
      `[solution-design] ${path}: Tidy did not settle the board in ${SETTLE_ROUNDS} rounds; ` +
        `returning ${canvas.width}×${canvas.height}, which is not a fixed point — ` +
        `pressing Tidy again will move it. See SETTLE_ROUNDS.`,
    );
  }
  return { canvas, sizes: bandsOn(canvas), settled };
}
