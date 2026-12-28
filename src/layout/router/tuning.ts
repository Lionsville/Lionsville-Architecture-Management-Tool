// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the router thinks a good route is, in one place. Distances are px; costs are
 * px too: a bend at 75 is worth a detour of 75 px to avoid.
 */

/** Gap a line keeps from a box where there is room. */
export const CLEARANCE = 16;
/** The least of that gap given up before the lanes themselves are squeezed. */
export const MIN_CLEARANCE = 12;
/** Gap a line keeps from the border of a group it is inside of. */
export const GROUP_CLEARANCE = 10;
/** Gap between two lines side by side. */
export const LANE = 14;
/** How near two runs may come end to end before they count as side by side. */
export const LANE_REACH = 10;
/** Gap an attachment keeps from the corner of its box, where the side is long enough. */
export const CORNER = 12;

export const COST = {
  bend: 75,
  crossing: 160,
  /** Through a box that is not an end: only ever where there is no way round. */
  throughBox: 4000,
  throughBoxPerPx: 20,
  /** Over the border of a group neither end is in, and per px inside it: going round is worth a good deal, and not anything. */
  groupBorder: 120,
  throughGroupPerPx: 0.7,
  /** In a channel with less room than a line and its clearance need. */
  tight: 120,
  tightPerPx: 5,
  /**
   * Close by a box though there is room on the other hand. The run cannot make way: a
   * track this near a box lies between two that are not beside each other, and the line
   * has to pass both. Two bends more look better.
   */
  graze: 40,
  grazePerPx: 1.5,
  /** Per px in a channel a line fits in, though not with its full clearance on both hands. */
  snugPerPx: 1,
  /** On a run that already has as many lines as fit. */
  full: 50,
  fullPerPx: 0.5,
  /** One more end on a side that has as many as fit. */
  fullSide: 70,
  /** Per px an attachment is off the middle of its side. */
  offCentre: 0.05,
  /**
   * How much of a line counts for a line it shares an end with. Such lines fan out of
   * one side, and `lanes.ts` orders them so that they part without crossing, which the
   * search cannot see.
   */
  sibling: 0.3,
  /** How much better another way has to be for a line to leave the course it had: more than one crossing. */
  habit: 200,
  /** Times every line is taken off the board and looked at again. */
  rounds: 4,
} as const;
