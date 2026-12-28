// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type {
  DesignConnection,
  DesignDiagram,
  DesignModel,
  DomainGroupRect,
  EdgeRoute,
  ElementId,
  Point,
  Rect,
} from '../model/types';
import { containerBoxes, placedNodes, placementSize } from '../model/placement';
import { nodeFigure } from '../model/kinds';
import { edgeRoutesOf, isAutoRoute, routeSides } from '../model/routes';
import { drawnRelations } from './drawnLinks';
import { edgeLabelSize } from './edgeLabelSize';
import { drawnLine, type RouterGroup, type RouterNode } from './router';
import { routeBoard } from './routerTransport';
import { labelRect, labelSpotFor, rectCentre, rectContainsPoint } from './routing';
import type { TidyResult } from './tidy';

/**
 * What to do with a connection the router DECLINED to route (see the branch in
 * {@link routeDiagramEdges} that acts on it).
 *
 * - `keep-stored` — re-emit the stored route verbatim. Correct only for a caller that
 *   did not move the nodes, because it is asserting the stored geometry still fits.
 * - `clear` — emit empty waypoints, i.e. "draw it straight". Correct for a caller that
 *   HAS moved the nodes, because the stored waypoints were measured against positions
 *   that no longer exist.
 */
export type DeclinedPolicy = 'keep-stored' | 'clear';

/**
 * Route every edge on a diagram round the boxes in its way, leaving the nodes exactly
 * where they are. **The one routing entry point in this package**: the toolbar's
 * "route connections only" calls it directly, and `tidy.ts` as its own last step, so a
 * tidied board and a hand-nudged board are routed by the same code against the same
 * boxes. Standalone it is the pass to run after nudging nodes by hand, when a full
 * Tidy would throw the manual layout away.
 *
 * The routing itself is `router/`'s, which knows rectangles and points: this module
 * translates the diagram into those, and pins the labels afterwards. Async because the
 * pass may run in a worker. Deterministic: the router takes everything in order of id.
 *
 * Two translation decisions are load-bearing:
 *
 * 1. **Group membership is GEOMETRIC, not by element domain.** A node belongs to the
 *    group box that holds its centre, whatever its `group` field says. That is what
 *    the user sees: group boxes are only recomputed by a full Tidy, so after a manual
 *    nudge the two can disagree, and this pass exists to run on a hand-nudged board.
 *    A centre inside more than one box picks the first by id, never by array order.
 * 2. **A container diagram's application boundary is a group and not a box.** It holds
 *    its components, so as a box it would be in the way of every line among them. As a
 *    group the lines of what is inside cross it freely, and a line between two
 *    neighbours outside goes round it when that is not much longer.
 *
 * The result is a {@link TidyResult} carrying routes ONLY: `placements` is empty and
 * `canvas`/`domainGroups` are omitted, so `applyTidyResult` commits the whole re-route
 * as ONE undo step without touching positions or layout config.
 *
 * `whenDeclined` is the ONE behaviour the two callers must not share; see the branch
 * that reads it. It defaults to route-only's answer because route-only is the caller
 * that runs on a board it did not touch.
 *
 * `routeOnlyBetween` narrows which connections this pass OWNS without narrowing the
 * board it routes against, which is what a per-group Tidy needs. The `diagram` always
 * carries every placement, because those are what the lines go round.
 *
 * `preserveRoutesFor` names lines that stay as they are: the stored route comes back
 * verbatim (waypoints, label anchor, sides and provenance) and its chip joins the ones
 * later labels dodge. The router is told where such a line really runs
 * (`RouteOptions.keep`), so the lines routed now cross it as little as they can and
 * never lie on it, however far a person dragged it from where a router would put it.
 * So are the lines this pass does not own whose own two ends stay put.
 *
 * `steady` is for a pass nobody asked for, after a card moved and while it is moving: a
 * line the router drew before keeps its course unless another is clearly better
 * (`RouteOptions.before`), so the rest of the board does not shift under the reader. A
 * pass somebody pressed for routes for the best.
 */
export async function routeDiagramEdges(
  model: DesignModel,
  diagram: DesignDiagram,
  whenDeclined: DeclinedPolicy = 'keep-stored',
  routeOnlyBetween?: ReadonlySet<ElementId>,
  preserveRoutesFor?: ReadonlySet<string>,
  steady = false,
): Promise<TidyResult> {
  const { rectById, nodes, routerGroups, boundary } = boxesOf(model, diagram);
  const storedRoutes = new Map(edgeRoutesOf(diagram).map((r) => [r.relationId, r] as const));
  // Only what this diagram draws, between the boxes it draws it at: a row nobody sees would push the ones they do aside.
  const drawable = drawnRelations(model, diagram);
  const owned = drawable.filter((c) => !routeOnlyBetween || (routeOnlyBetween.has(c.sourceId) && routeOnlyBetween.has(c.targetId)));
  const keep = linesKept(drawable, new Set(owned), storedRoutes, routeOnlyBetween, preserveRoutesFor);

  // The attach sides ride along from the stored rows: they are constraints the router
  // honours, not geometry it replaces, so a row that holds nothing but a side is still
  // routed, and routed out of the side it names.
  const connections = drawable.map((c) => ({
    id: c.id,
    sourceId: c.sourceId,
    targetId: c.targetId,
    ...routeSides(storedRoutes.get(c.id)),
  }));
  const before = steady ? { before: coursesOf(storedRoutes) } : {};
  const { routes, skipped } = await routeBoard({ nodes, groups: routerGroups, connections }, { only: new Set(owned.map((c) => c.id)), keep, ...before });
  // The lines that end at the boundary itself, once the rest have their ways: to them it is a box like the others.
  const atBoundary = owned.filter((c) => boundary && !keep.has(c.id) && (c.sourceId === boundary.id || c.targetId === boundary.id)).map((c) => c.id);
  if (boundary && atBoundary.length > 0) {
    const outer = await routeBoard({ nodes: [...nodes, boundary], groups: [], connections }, { only: new Set(atBoundary), keep: new Map([...keep, ...routes]), ...before });
    for (const [id, waypoints] of outer.routes) routes.set(id, waypoints);
  }

  // Every line as it is drawn, for the labels to stay on their own and off the others.
  const drawn = new Map<string, Point[]>();
  for (const c of drawable) {
    const waypoints = routes.get(c.id) ?? keep.get(c.id);
    if (waypoints) drawn.set(c.id, drawnLine(waypoints, rectById.get(c.sourceId)!, rectById.get(c.targetId)!, routeSides(storedRoutes.get(c.id))));
  }
  // The chips that have their place already: the ones of the lines that stay.
  const placed = drawable.flatMap((c) => (keep.has(c.id) ? chipAt(c, storedRoutes.get(c.id)?.labelPosition) ?? [] : []));
  const labelFor = labeller(nodes, diagram.geometry?.groups ?? [], drawn, placed);
  // In order of id, the key the router takes them by: labels are pinned greedily, so the
  // order decides who gets first pick of a crowded spot, and the model's array order is
  // not stable (adding an element reorders it).
  const inOrder = [...owned].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const edgeRoutes: EdgeRoute[] = [];
  /**
   * Re-emit a preserved route verbatim. Returns false when there is nothing stored
   * to preserve, so the caller falls through to the normal emit — "protect this
   * connection" and "this connection has geometry worth protecting" are different
   * facts.
   */
  const emitPreserved = (conn: DesignConnection): boolean => {
    const stored = storedRoutes.get(conn.id);
    if (!stored) return false;
    edgeRoutes.push({
      relationId: conn.id,
      waypoints: stored.waypoints,
      labelPosition: stored.labelPosition,
      source: stored.source,
      // The pin is what keeps a bend-less pinned row alive through the apply
      // step; dropping it here would unpin the line on every live pass.
      pinned: stored.pinned,
      // The sides likewise: constraints the user set, re-emitted with the row.
      ...routeSides(stored),
    });
    return true;
  };

  for (const conn of inOrder) {
    if (preserveRoutesFor?.has(conn.id) && emitPreserved(conn)) continue;

    const waypoints = routes.get(conn.id);
    if (!waypoints) {
      // DECLINED: no entry at all in the router's map. This is a node whose geometry
      // cannot be trusted, or a line to the boundary from inside it. An
      // entry with an EMPTY array is a different thing entirely — routed, and the
      // answer is "draw it straight".
      //
      // What to do about it depends on whether the CALLER moved the nodes, which is
      // why `whenDeclined` is a parameter and not a constant. Do not unify the two
      // branches — the asymmetry is the whole point:
      //
      // - `keep-stored` (route-only): nothing moved, so the stored route is still
      //   valid geometry for the board the user is looking at. Re-emit it verbatim so
      //   the pass can never make a diagram worse than the user left it. With nothing
      //   stored there is nothing to preserve, and omitting the entry leaves the edge
      //   exactly as it is.
      // - `clear` (Tidy): every node has just been repositioned, so a stored route is
      //   waypoints measured against positions that no longer exist — it would draw a
      //   bend around empty space, or through a node that moved into it. Emit empty
      //   waypoints so the edge falls back to a straight line, which is at least
      //   geometry that matches the board.
      if (whenDeclined === 'clear') {
        // The bends go; the attach sides stay, because they were never measured
        // against a position — a constraint survives the reflow that voids the geometry.
        edgeRoutes.push({
          relationId: conn.id,
          waypoints: [],
          source: 'auto',
          ...routeSides(storedRoutes.get(conn.id)),
        });
        continue;
      }
      // Same re-emit as a preserved route, for a different reason: there, the
      // caller asked us not to touch it; here, the router had no answer to give.
      // With nothing stored there is nothing to preserve, and omitting the entry
      // leaves the edge exactly as it is.
      emitPreserved(conn);
      continue;
    }

    // The router computed this one, so it is `auto`: handle-free, drawn at the
    // larger radius, and replaceable by the next automatic pass. The sides it was
    // routed under come back with it, or the next pass would route it free.
    edgeRoutes.push({
      relationId: conn.id,
      waypoints,
      labelPosition: labelFor(conn),
      source: 'auto',
      ...routeSides(storedRoutes.get(conn.id)),
    });
  }

  return { placements: [], edgeRoutes, skipped };
}

/** The diagram as the router takes it: every placed box at the size it is drawn, and the groups round them. */
function boxesOf(model: DesignModel, diagram: DesignDiagram) {
  const elementsById = new Map(model.elements.map((e) => [e.id, e]));
  const rectById = new Map<ElementId, Rect>();
  for (const placement of placedNodes(diagram)) {
    const element = elementsById.get(placement.id);
    if (!element) continue;
    const size = placementSize(nodeFigure(element, placement.zone), placement);
    rectById.set(placement.id, { x: placement.x, y: placement.y, width: size.width, height: size.height });
  }
  const boundaryId = diagram.kind === 'container' ? diagram.applicationElementId : undefined;
  if (diagram.kind === 'container') {
    // A container diagram draws every box but its boundary large enough to say its type, clear of its neighbours; route round that.
    const stored = new Map([...rectById].filter(([id]) => id !== boundaryId));
    for (const [id, rect] of containerBoxes(stored)) rectById.set(id, rect);
  }
  const boundary = boundaryId === undefined ? undefined : rectById.get(boundaryId);
  // A container diagram's one group is its boundary (see 2. on `routeDiagramEdges`).
  const routerGroups: RouterGroup[] = diagram.kind === 'container'
    ? (boundary ? [{ id: 'boundary', ...boundary }] : [])
    : diagram.geometry?.groups ?? [];
  const nodes: RouterNode[] = [...rectById].filter(([id]) => id !== boundaryId)
    .map(([id, rect]) => ({ id, rect, group: groupContaining(routerGroups, rect)?.id }));
  return { rectById, nodes, routerGroups, boundary: boundaryId !== undefined && boundary ? { id: boundaryId, rect: boundary } : undefined };
}

/** Where the router drew each line last. A line with no bends stored has no course: straight is what it finds again by itself. */
function coursesOf(stored: ReadonlyMap<string, EdgeRoute>): Map<string, Point[]> {
  return new Map([...stored].filter(([, row]) => isAutoRoute(row) && row.waypoints.length > 0).map(([id, row]) => [id, row.waypoints]));
}

/** The lines this pass leaves alone, with the waypoints they are drawn by. */
function linesKept(
  drawable: readonly DesignConnection[], owned: ReadonlySet<DesignConnection>, stored: ReadonlyMap<string, EdgeRoute>,
  routeOnlyBetween: ReadonlySet<ElementId> | undefined, preserveRoutesFor: ReadonlySet<string> | undefined,
): Map<string, Point[]> {
  const keep = new Map<string, Point[]>();
  for (const c of drawable) {
    const row = stored.get(c.id);
    if (owned.has(c)) {
      if (row && preserveRoutesFor?.has(c.id)) keep.set(c.id, row.waypoints);
    } else if (!routeOnlyBetween?.has(c.sourceId) && !routeOnlyBetween?.has(c.targetId)) {
      // Not this pass's line, and neither end moves: it is drawn as it is stored, straight when nothing is.
      keep.set(c.id, row?.waypoints ?? []);
    }
  }
  return keep;
}

/**
 * Places labels one after another, each off the ones before it. A label keeps off every
 * box but a boundary, which holds the whole diagram, and off every group its line does
 * not live in: on another group's box it reads as that group's.
 */
function labeller(
  nodes: readonly RouterNode[], groups: readonly DomainGroupRect[], drawn: ReadonlyMap<string, Point[]>, labels: Rect[],
): (conn: DesignConnection) => Point | undefined {
  const boxes = nodes.map((node) => node.rect);
  const groupOfNode = new Map(nodes.map((node) => [node.id, groupContaining(groups, node.rect)?.id]));
  return (conn) => {
    const size = edgeLabelSize(conn);
    const line = drawn.get(conn.id);
    if (!size || !line) return undefined;
    const source = groupOfNode.get(conn.sourceId);
    const owner = source !== undefined && source === groupOfNode.get(conn.targetId) ? source : undefined;
    const lines = [...drawn].filter(([id]) => id !== conn.id).map(([, other]) => other);
    const at = labelSpotFor(size, line, { boxes, groups: groups.filter((g) => g.id !== owner), labels, lines });
    if (at) labels.push(labelRect(at, size));
    return at;
  };
}

/**
 * The rect a stored chip occupies, centred on `at`. `undefined` when the connection
 * carries no label or was never pinned (an auto-centred chip moves with whatever the
 * edge does, so there is no fixed rect to reserve for it).
 */
function chipAt(conn: DesignConnection, at: Point | undefined): Rect | undefined {
  const size = at && edgeLabelSize(conn);
  if (!size || !at) return undefined;
  return labelRect(at, size);
}

/**
 * The group box a node sits in, by its centre. Ordered by name first so an
 * overlap resolves the same way on every run regardless of array order.
 */
function groupContaining(groups: readonly RouterGroup[], rect: Rect): RouterGroup | undefined {
  const centre = rectCentre(rect);
  let found: RouterGroup | undefined;
  for (const group of groups) {
    if (!rectContainsPoint(group, centre)) continue;
    if (found === undefined || group.id < found.id) found = group;
  }
  return found;
}
