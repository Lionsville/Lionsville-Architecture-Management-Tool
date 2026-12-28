// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * How a line is drawn between two cards: its corners, its path and where its label
 * stands. One answer for the line itself and for whoever has to know where every line on
 * the board runs, which is what a hop over another is worked out from (`LineJumps`).
 */
import { getBezierPath, getSmoothStepPath, getStraightPath, Position, stepPoints } from '../../flow';
import { closestSides } from '../../model/floatingEdgeMath';
import { drawnPolyline, roundedPolylinePath, routeRadius, routeSides } from '../../model/routes';
import type { AttachSide, Point, Rect } from '../../model/types';
import { edgePathKind } from './edgeStyle';
import type { FloatingEdgeData } from './FloatingEdge';

const POSITION_OF_SIDE: Record<AttachSide, Position> = {
  top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left,
};

export interface LineShape {
  path: string;
  label: Point;
  /** For its handles: `[start, ...waypoints, end]`, or both ends of a line without bends. */
  drawn: Point[];
  /** A line without bends leaves its side along this axis; absent on one with bends. */
  straightAxis?: 'horizontal' | 'vertical';
  /** Every corner as it is drawn; none for a curve, which nothing hops over. */
  corners: readonly Point[];
  radius: number;
}

/** Point halfway along the polyline (by arc length) — label anchor. */
function polylineMidpoint(points: readonly Point[]): Point {
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  let remaining = total / 2;
  for (let i = 0; i < points.length - 1; i += 1) {
    const length = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    if (length >= remaining && length > 0) {
      const t = remaining / length;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    remaining -= length;
  }
  return points[Math.floor(points.length / 2)] ?? points[0];
}

/** `byHand` is a drag under way: it looks manual, corners tight, before it has been written. */
export function lineShape(
  data: FloatingEdgeData | undefined, source: Rect, target: Rect, waypoints: Point[], byHand = false,
): LineShape {
  const kind = edgePathKind(data?.routing);
  // The sides each end is told to attach to — constraints, honoured by both branches.
  const sides = routeSides(data);
  if (waypoints.length > 0) {
    // Each end attaches where its adjacent waypoint's leg actually arrives — see
    // `routeEndAnchor`. An end with a fixed side attaches on that side, with a stub bend
    // when the leg cannot meet it square (`routeEndLeg`); the stubs are drawn, and
    // grabbable, like any other leg.
    const drawn = drawnPolyline(waypoints, source, target, sides);
    // "Orthogonal" means sharp corners on a routed line too.
    const radius = kind === 'orthogonal' ? 0 : routeRadius({ source: byHand ? 'manual' : data?.routeSource });
    return { path: roundedPolylinePath(drawn, radius), label: polylineMidpoint(drawn), drawn, corners: drawn, radius };
  }
  // Facing side CENTRES — used both to detect an axis-aligned pair and to draw the
  // straight line through both centres, bypassing the slot fan: a tidied aligned edge
  // must render dead straight, and the fan would tilt it into an S. An explicit curved
  // routing still arcs. A fixed side narrows the choice here too, so an aligned pair told
  // to leave from the top does not snap back to its facing sides.
  const centres = closestSides(source, target, sides);
  const aligned = Math.abs(centres.sourceX - centres.targetX) < 1 || Math.abs(centres.sourceY - centres.targetY) < 1;
  const straight = kind === 'straight' || (kind !== 'curved' && aligned);
  // Slotted anchors fan edges out across a node side; absent, the closest-side midpoints.
  const at = straight && aligned ? centres : data?.anchors ?? centres;
  const ends = {
    sourceX: at.sourceX, sourceY: at.sourceY, sourcePosition: POSITION_OF_SIDE[at.sourcePosition],
    targetX: at.targetX, targetY: at.targetY, targetPosition: POSITION_OF_SIDE[at.targetPosition],
  };
  const drawn = [{ x: at.sourceX, y: at.sourceY }, { x: at.targetX, y: at.targetY }];
  const straightAxis = at.sourcePosition === 'left' || at.sourcePosition === 'right' ? 'horizontal' as const : 'vertical' as const;
  const shaped = ([path, x, y]: [string, number, number]) => ({ path, label: { x, y }, drawn, straightAxis });
  if (straight) return { ...shaped(getStraightPath(ends)), corners: drawn, radius: 0 };
  if (kind === 'curved') return { ...shaped(getBezierPath(ends)), corners: [], radius: 0 };
  // 'smoothstep' (rounded, the default) or 'orthogonal' (sharp corners).
  const radius = kind === 'orthogonal' ? 0 : 8;
  return { ...shaped(getSmoothStepPath({ ...ends, borderRadius: radius })), corners: stepPoints(ends), radius };
}
