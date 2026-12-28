// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { DesignDiagram, DesignElement, DesignModel, DomainGroupRect, EdgeRoute, ElementId, Layer7Zone, PlacedNode, Point, Rect, ResizableZone } from '../model/types';
import { containerBoxSize, domainGroupForPoint, domainGroupRectMap, memberOf, nodeGeometryOf, placedNodes, placementRect, placementSize, unionRects } from '../model/placement';
import { placesLayers } from '../model/categories';
import { nodeFigure } from '../model/kinds';
import { BAND_AXIS, boardForDepth, RESIZABLE_ZONES } from '../model/zones';
import { bandBoardOf, growBands, type BandGrowth } from '../model/bandRoom';
import { edgeRoutesOf, manualRouteIds } from '../model/routes';
import type { ArrangeOptions } from './arrange';
import { bandDepth, bandNeeds, bandTargets, flowBand, type BandMembers } from './bandFlow';
import { categoryLayerMoves } from './categoryLayers';
import { drawnLinks } from './drawnLinks';
import { LayoutRefused } from './layoutRefusal';
import type { SkippedLines } from './router';
import { routeDiagramEdges } from './routeOnly';
import { layeredBoundary, layOutContainers } from './tidyContainer';
import { layOutGroup, layOutGroupsWhole, layOutInsideGroups, layOutLandscape, leaveLandscape, type LandscapeResult, type LandscapeTask } from './tidyLandscape';

/**
 * "Tidy" auto-layout. The zone grammar is preserved: bands re-flow as rows or
 * columns round the landscape, domain groups stay together, and a container
 * diagram keeps its containers inside the application's boundary.
 *
 * **`arrange/` places; the router routes.** This is where a view becomes the
 * rectangles, clusters and links `arrange` knows, and its answer a view again.
 * Every entry point finishes by handing the settled board to
 * `routeDiagramEdges`, the same pass "route connections only" runs, so every
 * line is routed by one router against one set of obstacles.
 */

/**
 * The board a routing pass should see: this view with a laid-out result on it.
 *
 * A tidy answers with placed nodes and group boxes, and the router wants a
 * whole diagram — so this is where the answer is put back into the two halves
 * ADR-0012 §6 keeps apart, in one place rather than at every call.
 */
function boardWith(
  diagram: DesignDiagram,
  placed: readonly PlacedNode[],
  laid: { domainGroups?: DomainGroupRect[]; canvas?: { width: number; height: number } } = {},
): DesignDiagram {
  return {
    ...diagram,
    members: placed.map(memberOf),
    geometry: {
      ...diagram.geometry,
      nodes: placed.map(nodeGeometryOf),
      ...(laid.canvas !== undefined ? { canvas: laid.canvas } : {}),
      ...(laid.domainGroups !== undefined ? { groups: laid.domainGroups } : {}),
    },
  };
}

/**
 * How many boxes one pass will lay out.
 *
 * The placement runs on the calling thread and cannot be stopped half way, so
 * this is where a wait stops being one a person sits through. On a fast laptop
 * a board of 150 takes about a fifth of a second to place, 400 under half of
 * one and 1,500 about two (`arrange/arrange.perf.test.ts`); how much one pass
 * looks for is bounded (`arrange/refine.ts`, `Effort`), so the lines on a
 * board add little to that. A board past it is refused with its count, because
 * the honest answer there is fewer boxes on this view.
 */
export const MAX_TIDY_NODES = 1500;

function refuseTooLarge(count: number): void {
  if (count > MAX_TIDY_NODES) throw new LayoutRefused('tooLarge', { count, limit: MAX_TIDY_NODES });
}

/**
 * Session settings for a Tidy run (held in editor state — nothing is persisted
 * on the model). Every field has a neutral default in
 * {@link DEFAULT_TIDY_OPTIONS}, so callers that don't care can omit them.
 */
export interface TidyOptions {
  /**
   * Main flow axis. `auto` lays the board out both ways and keeps the better
   * (`arrange/score.ts`); a container diagram with its layers named reads down.
   * `hybrid` runs the groups across and what is inside each of them down.
   */
  direction: 'horizontal' | 'vertical' | 'auto' | 'hybrid';
  /** How much air between nodes. */
  density: 'compact' | 'normal' | 'spacious';
  /**
   * Leave alone every route a PERSON placed — bend points and hand-positioned
   * label chips alike. Feedback item 5.
   *
   * Renamed from `preserveManualRoutes`, and the rename is deliberate churn
   * rather than tidying: the semantics genuinely changed and a reader must not
   * carry the old option's caveats across. That one keyed off waypoint presence,
   * which was the only signal the model carried, so it protected an earlier
   * Tidy's own output, could not see a chip somebody had dragged, and was
   * documented as a heuristic. With provenance on the route the predicate is
   * exact and all three of those are fixed at once.
   *
   * ON by default since the routing phase: a person's bends and pins are the one
   * thing on the board a Tidy has no business discarding, and "Re-route
   * everything (ignore pins)" exists for the case where they want it to. The cost
   * is known — a pinned bend on a reflowed board can end up bending around empty
   * space — and it is the user's to spend: untick the box, or reset the line.
   */
  pinAnchorPoints: boolean;
  /**
   * Overall tidy only: leave every domain group where the user put it. Each
   * group keeps its current TOP-LEFT and only its members are re-laid-out
   * inside; the box still resizes to hug them (a fixed box would leave members
   * overflowing a group that grew). Loose landscape nodes are left alone too —
   * there is no room to reflow them without walking over the pinned boxes.
   */
  pinGroups: boolean;
  /**
   * Keep what is INSIDE each group exactly as it is; the boxes themselves may
   * still move. Feedback item 2.
   *
   * Distinct from {@link pinGroups}, which pins the box POSITION and re-lays-out
   * the members. Box position × member layout is a four-cell matrix and all four
   * cells mean something:
   *
   * | box | members | what a tidy does |
   * | --- | --- | --- |
   * | free | free | today's default: everything is placed |
   * | pinned | free | `pinGroups`: the box stays, members reflow inside it |
   * | free | **pinned** | the GROUPS are arranged; each curated interior travels along rigidly |
   * | pinned | pinned | "tidy everything except my groups": bands reflow, routes update, groups untouched |
   *
   * Two independent checkboxes rather than a three-way control, because they are
   * independent, both are "pin", and one of them already existed.
   */
  pinGroupContents: boolean;
}

export const DEFAULT_TIDY_OPTIONS: TidyOptions = {
  direction: 'auto',
  density: 'normal',
  pinAnchorPoints: true,
  pinGroups: false,
  pinGroupContents: false,
};

/**
 * The connections whose STORED route a pass must not overwrite — the exact
 * predicate that replaced the old waypoint-presence heuristic.
 *
 * A route is protected when the user placed it, full stop. Waypoints are not
 * consulted at all, which is what finally covers a label-only route: a chip
 * somebody dragged carries no bend points and used to look like nothing.
 *
 * Empty when the option is off, so the caller passes the result unconditionally
 * and `routeDiagramEdges` sees an empty set rather than a special case. On, it is
 * `manualRouteIds` — the SAME set the live pass, the drag preview and "Route
 * connections" protect, pinned rows included, so a Tidy with the box ticked can
 * never disagree with them about whose line a route is.
 */
/**
 * Of the routes a person placed, those a Tidy of the whole board has left behind: with a
 * bend out past everything on the board as it now stands. A board half as wide as it was
 * has nothing where such a bend was put round it, and keeping it drew the line out into
 * the open and back. And with a bend that led square into a card which has moved from in
 * front of it: kept, it drew the line askew into the card's corner. Those are routed as any
 * other; one that was pinned never is.
 */
function leftBehind(diagram: DesignDiagram, board: DesignDiagram, model: DesignModel): ReadonlySet<string> {
  const kinds = new Map(model.elements.map((element) => [element.id, element]));
  const rectsOn = (view: DesignDiagram) => new Map(placedNodes(view).flatMap((placement) => {
    const element = kinds.get(placement.id);
    return element ? [[placement.id, placementRect(nodeFigure(element, placement.zone), placement)] as const] : [];
  }));
  const [were, are] = [rectsOn(diagram), rectsOn(board)];
  const all = unionRects([...are.values()]);
  if (!all) return new Set();
  const out = ({ x, y }: Point) => x < all.x - PAST_THE_BOARD || y < all.y - PAST_THE_BOARD
    || x > all.x + all.width + PAST_THE_BOARD || y > all.y + all.height + PAST_THE_BOARD;
  const relations = new Map(model.relations.map((relation) => [relation.id, relation]));
  const askew = ({ relationId, waypoints }: EdgeRoute) => {
    const relation = relations.get(relationId);
    if (!relation || waypoints.length === 0) return false;
    return ([[relation.sourceId, waypoints[0]], [relation.targetId, waypoints[waypoints.length - 1]]] as const)
      .some(([id, bend]) => facesSquarely(were.get(id), bend) && !facesSquarely(are.get(id), bend));
  };
  return new Set(edgeRoutesOf(diagram).filter((route) => !route.pinned && (route.waypoints.some(out) || askew(route))).map((route) => route.relationId));
}

/** Whether a line from this bend can enter the card straight up, down or across. */
const facesSquarely = (rect: Rect | undefined, { x, y }: Point) => rect !== undefined
  && ((x >= rect.x && x <= rect.x + rect.width) || (y >= rect.y && y <= rect.y + rect.height));

/** A line may run round the outside of a board this far off and still be on it. */
const PAST_THE_BOARD = 120;

const without = (ids: ReadonlySet<string>, gone: ReadonlySet<string>): ReadonlySet<string> => new Set([...ids].filter((id) => !gone.has(id)));

export function preservedRouteIds(
  diagram: Pick<DesignDiagram, 'lines' | 'geometry'>,
  pinAnchorPoints: boolean,
): ReadonlySet<string> {
  if (!pinAnchorPoints) return EMPTY_PRESERVED;
  return manualRouteIds(diagram);
}

const EMPTY_PRESERVED: ReadonlySet<string> = new Set<string>();

/** The least room between two boxes, per density step; a gap lines run through is opened for them. */
const DENSITY_GAP: Record<TidyOptions['density'], number> = {
  compact: 24,
  normal: 36,
  spacious: 64,
};

function arrangeOptions({ direction, density }: TidyOptions): ArrangeOptions {
  const gap = DENSITY_GAP[density];
  if (direction === 'hybrid') return { direction: 'across', within: 'down', gap };
  return { direction: direction === 'auto' ? 'either' : direction === 'horizontal' ? 'across' : 'down', gap };
}

/**
 * What one Tidy run commits: element positions plus, for layer7, the landscape
 * domain-group rects re-sized to hug their laid-out members. `domainGroups` is
 * absent for container diagrams (their one boundary is an ordinary placement).
 * The rects are MERGED into `geometry.groups` by id (create-or-resize:
 * an existing rect is resized in place, a new group's is appended) — see
 * `applyTidyResult`. Each rect is derived from its members' final bounds, so it
 * follows them.
 */
export interface TidyResult {
  placements: PlacedNode[];
  domainGroups?: DomainGroupRect[];
  /**
   * Layer7 only: the board its landscape and its bands need, larger or smaller
   * than it was, within CANVAS_SIZE_LIMITS. Absent for container diagrams (no zones).
   */
  canvas?: { width: number; height: number };
  /** Layer7 only: the band sizes, where a band had to grow for the rows its members come to. */
  zones?: Partial<Record<ResizableZone, { size: number }>>;
  /**
   * The routed edges, in final flow coordinates: interior waypoints only
   * (FloatingEdge computes its own endpoint anchors) plus, for a labelled edge, the
   * spot its chip is pinned to. An entry with empty `waypoints` means "routed, and
   * draw it straight" — `applyTidyResult` clears any stale manual route for it.
   *
   * Every connection with both endpoints on the diagram gets an entry, including one
   * the router declined: Tidy emits EMPTY waypoints for it rather than omitting it,
   * because it just repositioned the nodes and the stored route is stale geometry.
   * Route-only, which moves nothing, re-emits the stored route instead — see
   * {@link DeclinedPolicy}. An entry is missing only for a connection with an
   * endpoint that is not on this diagram at all.
   */
  edgeRoutes?: EdgeRoute[];
  /**
   * This result covers only PART of the diagram (one domain group — see
   * {@link tidyGroup}). `applyTidyResult` then touches exactly what is listed
   * here and leaves the rest alone; a FULL tidy additionally clears every
   * manual edge route it did not produce, because it reflowed the whole board.
   */
  partial?: boolean;
  /**
   * The router threw and this result therefore carries NO `edgeRoutes` — the
   * placements are still good and still meant to be applied. Set only by
   * {@link routeOrDegrade}; route-only has no placements to save and lets the
   * rejection through instead.
   *
   * Routing is the last step of every Tidy, so without this the whole promise
   * rejects and a WASM load failure throws away a layout already computed.
   * The caller applies the result and reports this separately, because a board
   * that is tidy but unrouted is worth keeping and not worth staying quiet about.
   */
  routingError?: unknown;
  /**
   * Tiers the router REFUSED for being over `MAX_CONNECTORS_PER_TIER`, and which
   * connections were in them. Empty on the normal path.
   *
   * Distinct from {@link routingError}, which means the router broke. This means
   * it worked and declined — a board too crowded to route without freezing the
   * tab. Both are worth saying; neither is the same as success.
   *
   * **Every caller reports it**, not just live mode: an over-cap Tidy or
   * route-only press was previously the measured "0 of 200 routed, in 0.3 ms,
   * reported as success", because a dropped tier is a filter rather than a
   * `routingError` and nothing downstream ever fired.
   */
  skipped?: SkippedLines[];
}

/**
 * Route the settled board, degrading to "no routes at all" if the router fails.
 *
 * `applyTidyResult` skips its whole edge-route branch on an absent `edgeRoutes`,
 * so the placements land and every stored route is left exactly as it was. That is
 * the wrong geometry for a board Tidy just reflowed, and it is still far better
 * than the alternative of discarding the placements too.
 */
async function routeOrDegrade(
  ...args: Parameters<typeof routeDiagramEdges>
): Promise<Pick<TidyResult, 'edgeRoutes' | 'routingError' | 'skipped'>> {
  try {
    const { edgeRoutes, skipped } = await routeDiagramEdges(...args);
    return { edgeRoutes, skipped };
  } catch (routingError) {
    return { routingError };
  }
}

export async function tidyLayer7(
  model: DesignModel,
  given: DesignDiagram,
  options: TidyOptions = DEFAULT_TIDY_OPTIONS,
): Promise<TidyResult> {
  const elements = new Map(model.elements.map((element) => [element.id, element]));
  const { diagram, zones } = withDeepBands(given, elements);
  const byZone = new Map<Layer7Zone, PlacedNode[]>();
  for (const placement of placedNodes(diagram)) {
    if (!elements.has(placement.id)) continue;
    const zone = placement.zone ?? 'landscape';
    byZone.set(zone, [...(byZone.get(zone) ?? []), placement]);
  }
  refuseTooLarge([...byZone.values()].reduce((sum, members) => sum + members.length, 0));

  const geometry = diagram.geometry;
  const links = drawnLinks(model, diagram);
  const bands = RESIZABLE_ZONES.map((zone) => ({ zone, members: byZone.get(zone) ?? [], elements }));
  const needs = Object.fromEntries(bands.map((band) => [band.zone, bandNeeds(band, geometry)])) as Record<ResizableZone, number>;
  const landscape = landscapeOf({
    placements: byZone.get('landscape') ?? [], elements, geometry, links,
    bands: new Map(bands.flatMap((band) => band.members.map((member) => [member.id, band.zone] as const))),
    bandsNeed: { width: Math.max(needs.actors, needs.management), height: Math.max(needs.inputChannels, needs.externalSystems) },
    leastBoard: leastBoardFor(bands),
    options: arrangeOptions(options),
  }, options);

  // The bands last, on the board the landscape settled: each member goes where
  // what it talks to there has ended up.
  const board = { ...(geometry ?? {}), canvas: landscape.canvas };
  const standing = new Map(landscape.placements.map((placement) => {
    const size = placementSize(nodeFigure(elements.get(placement.id) as DesignElement, placement.zone), placement);
    return [placement.id, { x: placement.x, y: placement.y, ...size }];
  }));
  const drawn = { relations: model.relations.filter((relation) => links.some((link) => link.id === relation.id)) };
  const placements: PlacedNode[] = [
    ...bands.flatMap((band) => flowBand(band, board, bandTargets(drawn, [...band.members], standing, BAND_AXIS[band.zone]))),
    ...landscape.placements,
  ];

  // `'clear'` is the load-bearing argument, and it is where Tidy MUST diverge from
  // route-only. Route-only keeps the stored route of an edge the router declines,
  // because it moved nothing and that geometry still fits the board. Tidy has just
  // repositioned every node, so the same stored route describes positions that no
  // longer exist — reinstating it would draw a bend around empty space, or straight
  // through a node that moved into it. The routes a person placed are exempt: one
  // argument says what to do with the router's output, the other which routes are
  // not the router's to produce.
  const routed = await routeOrDegrade(
    model, boardWith(diagram, placements, landscape), 'clear', undefined,
    without(preservedRouteIds(diagram, options.pinAnchorPoints), leftBehind(diagram, boardWith(diagram, placements, landscape), model)),
  );
  return { placements, domainGroups: landscape.domainGroups, canvas: landscape.canvas, ...(zones ? { zones } : {}), ...routed };
}

/**
 * The view with every band deep enough for the rows its members come to
 * (`model/bandRoom.ts`). What is beside a band that grew has moved over by as
 * much, so a landscape somebody pinned is still clear of it.
 */
function withDeepBands(diagram: DesignDiagram, elements: ReadonlyMap<ElementId, DesignElement>): { diagram: DesignDiagram; zones?: BandGrowth['zones'] } {
  const board = bandBoardOf(diagram, (id, zone) => { const element = elements.get(id); return element && nodeFigure(element, zone); });
  const growth = growBands(board, RESIZABLE_ZONES.map((zone) => ({
    zone, depth: bandDepth({ zone, members: board.nodes.flatMap(({ placement }) => (placement.zone === zone ? [placement] : [])), elements }),
  })));
  if (!growth) return { diagram };
  const nodes = new Map(growth.nodes.map((node) => [node.id, nodeGeometryOf(node)]));
  const groups = new Map(growth.groups.map((group) => [group.id, group]));
  const routes = new Map(growth.routes.map((route) => [route.relationId, route]));
  const { geometry } = diagram;
  return {
    zones: growth.zones,
    diagram: {
      ...diagram,
      geometry: {
        ...geometry,
        canvas: growth.canvas,
        zones: growth.zones,
        nodes: (geometry?.nodes ?? []).map((node) => nodes.get(node.id) ?? node),
        ...(geometry?.groups ? { groups: geometry.groups.map((group) => groups.get(group.id) ?? group) } : {}),
        ...(geometry?.routes ? {
          routes: geometry.routes.map((route) => {
            const moved = routes.get(route.relationId);
            return moved ? { ...route, waypoints: moved.waypoints, ...(moved.labelPosition ? { labelPosition: moved.labelPosition } : {}) } : route;
          }),
        } : {}),
      },
    },
  };
}

/** The least board on which every band may be as deep as its rows are. */
function leastBoardFor(bands: readonly BandMembers[]): { width: number; height: number } {
  const least = { width: 0, height: 0 };
  for (const band of bands) {
    const across = BAND_AXIS[band.zone] === 'row' ? 'height' : 'width';
    least[across] = Math.max(least[across], boardForDepth(band.zone, bandDepth(band)));
  }
  return least;
}

/** Which cell of the matrix this pass is in (see `TidyOptions.pinGroupContents`). */
function landscapeOf(task: LandscapeTask, options: TidyOptions): LandscapeResult {
  if (options.pinGroups) return options.pinGroupContents ? leaveLandscape(task) : layOutInsideGroups(task);
  return options.pinGroupContents && task.placements.some((placement) => placement.group) ? layOutGroupsWhole(task) : layOutLandscape(task);
}

/**
 * Tidy ONE domain group in place (right-click → "Tidy this group").
 *
 * Only that group's members move, laid out by the connections BETWEEN them; the
 * box stays anchored at its current top-left and is resized to hug the result.
 * Everything else — other groups, band nodes, the canvas size — is untouched,
 * so the result is {@link TidyResult.partial}. One commit, one undo step.
 *
 * Membership is by CONTAINMENT (the placement's centre lies in the box), the
 * same rule that assigns membership when an element is dropped (Layer7Canvas),
 * so what the user sees inside the box is what gets tidied.
 */
export async function tidyGroup(
  model: DesignModel,
  diagram: DesignDiagram,
  groupId: string,
  options: TidyOptions = DEFAULT_TIDY_OPTIONS,
): Promise<TidyResult> {
  const empty: TidyResult = { placements: [], partial: true };
  const groups = domainGroupRectMap(diagram.geometry?.groups);
  const box = groups.get(groupId);
  if (!box) return empty;

  const elements = new Map(model.elements.map((element) => [element.id, element]));
  const members = placedNodes(diagram).filter((placement) => {
    const element = elements.get(placement.id);
    if (!element || (placement.zone ?? 'landscape') !== 'landscape') return false;
    const size = placementSize(nodeFigure(element, placement.zone), placement);
    const centre = { x: placement.x + size.width / 2, y: placement.y + size.height / 2 };
    return domainGroupForPoint(centre, groups) === groupId;
  });
  if (members.length === 0) return empty;
  refuseTooLarge(members.length);

  const { placements, rect } = layOutGroup({ elements, links: drawnLinks(model, diagram), options: arrangeOptions(options) }, groupId, members, box);

  // Route against the WHOLE board, but own only the edges INSIDE the group. The two
  // must stay separate: the placements are the router's obstacle set, so cutting them
  // down to the members would hide every loose landscape card from it — and an
  // intra-group route is not confined to its box, so the first edge nudged out of the
  // box would then be drawn blind through one.
  //
  // Edges CROSSING the box (one endpoint inside, one out) are excluded by
  // `memberIds`. Their inside endpoint moved, so a stored route may now look stale,
  // but a group tidy must not reach outside the box, and the result is `partial`, so
  // anything absent here is left untouched.
  const laidById = new Map(placements.map((placement) => [placement.id, placement]));
  const routed = await routeOrDegrade(
    model,
    boardWith(
      diagram,
      placedNodes(diagram).map((placement) => laidById.get(placement.id) ?? placement),
      { domainGroups: (diagram.geometry?.groups ?? []).map((group) => (group.id === groupId ? rect : group)) },
    ),
    'clear',
    new Set(laidById.keys()),
    preservedRouteIds(diagram, options.pinAnchorPoints),
  );
  return { placements, domainGroups: [rect], ...routed, partial: true };
}

/**
 * The same matrix as a landscape's, with "the boundary" for "a group": its
 * contents pinned, it is one box and they ride along inside it; its place
 * pinned, everything is laid out round where it stands.
 */
export async function tidyContainer(
  model: DesignModel,
  diagram: DesignDiagram,
  options: TidyOptions = DEFAULT_TIDY_OPTIONS,
): Promise<TidyResult> {
  refuseTooLarge(placedNodes(diagram).length);
  const placements = layOutContainers({
    model, diagram, links: drawnLinks(model, diagram), options: arrangeOptions(options),
    contentsWhole: options.pinGroupContents, boundaryStays: options.pinGroups,
  });
  // `'clear'` for the same reason as layer7: this pass moved the components, so a
  // stored route for an edge the router declined is stale geometry.
  const routed = await routeOrDegrade(
    model, boardWith(diagram, placements), 'clear', undefined,
    without(preservedRouteIds(diagram, options.pinAnchorPoints), leftBehind(diagram, boardWith(diagram, placements), model)),
  );
  return { placements, ...routed };
}

/**
 * A row per category of the application's own containers, in the order they stand, and
 * everything else laid out round them, as one result and so one step. Another
 * application's containers are in that one's layers, and stand outside with the rest.
 * Every line, whoever bent it: none of its old bends still fits.
 */
export async function layersByCategory(model: DesignModel, diagram: DesignDiagram): Promise<TidyResult> {
  const byId = new Map(model.elements.map((element) => [element.id, element]));
  const options: TidyOptions = { ...DEFAULT_TIDY_OPTIONS, pinAnchorPoints: false };
  // An application that says where its layers stand has them there, however the board is now.
  if (placesLayers(byId.get(diagram.applicationElementId ?? ''))) return tidyContainer(model, diagram, options);
  const own = placedNodes(diagram).flatMap((placement) => {
    const element = byId.get(placement.id);
    if (element?.kind !== 'component' || element.parentId !== diagram.applicationElementId) return [];
    // At the size it is drawn, as every layout of a container diagram measures a box.
    return [{ id: placement.id, x: placement.x, y: placement.y, ...containerBoxSize('component', placement), ...(element.category ? { category: element.category } : {}) }];
  });
  const moves = new Map(categoryLayerMoves(own).map((move) => [move.id, move]));
  const held = unionRects(own.map((box) => ({ ...box, ...moves.get(box.id) })));
  const placements = placedNodes(diagram).map((placement) => {
    if (held && placement.id === diagram.applicationElementId) return { ...placement, ...layeredBoundary(held) };
    const move = moves.get(placement.id);
    return move ? { ...placement, x: move.x, y: move.y } : placement;
  });
  return tidyContainer(model, boardWith(diagram, placements), { ...options, pinGroupContents: held !== undefined });
}
