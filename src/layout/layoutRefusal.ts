// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Why a layout pass produced no board. `cancelled` is a host's own: nothing here can be stopped half way. */
export type LayoutRefusal = 'cancelled' | 'tooLarge';

/**
 * A pass that did not produce a board, and why.
 *
 * A reason rather than a sentence: the words belong to whoever is showing them,
 * and this module has no string table of its own — the same arrangement as
 * `SkippedLines`, which the router reports and the editor words.
 */
export class LayoutRefused extends Error {
  readonly reason: LayoutRefusal;
  /** For `tooLarge`: how many boxes were asked for, and how many fit. */
  readonly count?: number;
  readonly limit?: number;

  constructor(reason: LayoutRefusal, detail?: { count: number; limit: number }) {
    super(reason);
    this.name = 'LayoutRefused';
    this.reason = reason;
    this.count = detail?.count;
    this.limit = detail?.limit;
  }
}

export function isLayoutRefusal(error: unknown, reason?: LayoutRefusal): error is LayoutRefused {
  return error instanceof LayoutRefused && (reason === undefined || error.reason === reason);
}
