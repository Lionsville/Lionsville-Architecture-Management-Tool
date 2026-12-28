// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Orthogonal routes round boxes. Rectangles, ids and points in; waypoints out. */
export { routeLines, WORK_LIMIT } from './routeLines';
export { drawnLine } from './paths';
export { CLEARANCE, LANE, MIN_CLEARANCE } from './tuning';
export type {
  RouteOptions, RouterConnection, RouterGroup, RouterInput, RouterNode, RouterResult, SkippedLines,
} from './types';
