// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { AttachSide, Point, Rect } from '../../model/types';

/**
 * What the router takes and answers: rectangles, ids and points. Nothing here
 * knows what a box stands for, so the same router serves any canvas.
 */

/** A box. Lines go round it, and may end at it. */
export interface RouterNode {
  id: string;
  rect: Rect;
  /** The group box it belongs to, by {@link RouterGroup.id}. */
  group?: string;
}

/**
 * A box drawn round other boxes. A line may enter and leave the ones its own ends
 * are in, and goes round any other when that is not much longer.
 */
export interface RouterGroup extends Rect {
  id: string;
}

/** One line to route. */
export interface RouterConnection {
  id: string;
  sourceId: string;
  targetId: string;
  /**
   * The side of each box the line must leave from / arrive at. Absent = the router
   * chooses. A set side is a constraint and not a preference: an awkward pair of
   * sides yields a detour, never another side.
   */
  sourceSide?: AttachSide;
  targetSide?: AttachSide;
}

export interface RouterInput {
  nodes: readonly RouterNode[];
  groups: readonly RouterGroup[];
  connections: readonly RouterConnection[];
}

/** Lines the router would not answer for, and how many. */
export interface SkippedLines {
  connectorCount: number;
  connectionIds: string[];
}

/**
 * What a pass produced.
 *
 * `routes` holds the INTERIOR waypoints of each line: the renderer attaches each
 * end where its adjacent leg arrives (`routeEndLeg`), so the attachment is not
 * stored. An end with a fixed side is the exception: its attachment point is kept
 * as the first or last waypoint, because the side is the person's. An EMPTY array
 * is a line the renderer draws straight from side to side by itself; a straight
 * line that runs off the middle of a side carries one waypoint that says where.
 *
 * `skipped` names the lines whose geometry cannot be trusted (a box at `NaN`).
 * They are absent from `routes`, and absence means "keep what is stored".
 */
export interface RouterResult {
  routes: Map<string, Point[]>;
  skipped: SkippedLines[];
}

export interface RouteOptions {
  /** Route these only. Absent = every connection. */
  only?: ReadonlySet<string>;
  /**
   * Lines that stay as they are, by id, as waypoints in the form
   * {@link RouterResult.routes} has them. They are drawn already, so the lines
   * routed now cross them as little as they can and never run on top of them.
   * They are not in the answer.
   */
  keep?: ReadonlyMap<string, readonly Point[]>;
  /**
   * Where lines ran before, by id and as waypoints like `keep`. Such a line takes its
   * course up again as well as the boxes let it, and leaves it only for one that is
   * better by more than a little (`COST.habit`). So a box that moves takes its own lines
   * with it, and the rest of the board stays as the reader knows it. Without it a board
   * is routed for the best, and a few px can tip lines far away into another way as good.
   */
  before?: ReadonlyMap<string, readonly Point[]>;
  /**
   * How much searching the pass may do, in steps. Counted rather than timed, so a
   * board routes the same on a slow machine; {@link WORK_LIMIT} says what it costs.
   * Past it, the lines still to do get a direct route and nothing is tried twice.
   */
  workLimit?: number;
}
