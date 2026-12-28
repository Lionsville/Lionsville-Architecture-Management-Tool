// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { MarkerType, type Edge } from '@xyflow/react';
import type { DesignDiagram, DesignElement, DesignModel, EdgeRoute, ElementId, Rect } from '../model/types';
import type { ElementNode, ElementNodeData, StandInNote } from './nodes/nodeData';
import type { OverlayMark } from './theme/overlayColors';
import type { FloatingEdgeData } from './edges/FloatingEdge';
import type { EdgeAnchors } from '../model/floatingEdgeMath';
import { aspectConfigFor, withDerivedAspects } from '../model/aspects';
import { resolveArrowheads, resolveEdgeStroke } from './edges/edgeStyle';
import { assignEdgeAnchors } from '../model/floatingEdgeMath';
import { placedNodes,
  containerBoxes,
  nodeMaxSize,
  nodeMinSize,
  placementRect,
  placementSize,
  unionRects,
} from '../model/placement';
import { nodeFigure } from '../model/kinds';
import { hoistedEnd, isComponentView, landedInterfaces } from '../model/containerDiagram';
import { isFlow } from '../model/relations';
import { edgeRoutesOf, isAutoRoute, routeSides, routeSource } from '../model/routes';
import { isGoneOn, phaseAt } from '../model/lifecycle';
import { livenessOf } from '../model/liveness';

/**
 * Pure projection of (effective model + active diagram) onto React Flow
 * nodes/edges. The canvas re-derives this whenever the model changes; live
 * drag positions live in React Flow's local state until drag-stop commits
 * them into the overlay.
 */

export interface BuildGraphArgs {
  model: DesignModel;
  diagram: DesignDiagram;
  readOnly: boolean;
  selectedElementIds?: ReadonlySet<ElementId>;
  selectedConnectionIds?: ReadonlySet<string>;
  edgeColor: string;
  /**
   * Toolbar toggle (U5): propagated onto every node's data for the badge, and
   * — since ADR-0010 — what decides whether `buildEdges` draws the replaces
   * mark between an element and its successor. Defaults to on when omitted,
   * so edge-only call sites need not supply it.
   */
  showLifecycle?: boolean;
  /**
   * What the replaces mark says on its line (ADR-0010). Words are the host's;
   * absent draws the mark without a label.
   */
  replacesLabel?: string;
  /**
   * What a line is called to a screen reader, from the names at its two ends:
   * the host's words. Absent leaves React Flow's own, which names the ids.
   */
  lineName?(source: string, target: string): string;
  /**
   * Elements being dragged right now. Edges incident to one of them render as if
   * they had no stored route, so the line follows the cursor instead of hanging
   * off a bend measured against the position the node just left.
   *
   * `buildEdges` only — nodes are unaffected. Presentation state, never committed:
   * an aborted drag leaves the stored route exactly as it was.
   */
  draggingElementIds?: ReadonlySet<ElementId>;
  /**
   * Routes computed for the drag IN FLIGHT, keyed by connection id — geometry the
   * router produced for where the cards are right now, which the model does not yet
   * know about.
   *
   * Presentation state exactly like {@link draggingElementIds}: nothing here is
   * committed, so abandoning the drag leaves the stored route untouched. Where an
   * entry exists it WINS over the stored route and over the suppression above —
   * suppressing geometry we just computed would be the one outcome worse than either
   * half alone. Where it does not (over the preview ceiling, before the gesture's
   * first result lands, or on a `manual` route the pass deliberately preserved),
   * everything behaves exactly as it did before the preview existed.
   */
  previewRoutes?: ReadonlyMap<string, EdgeRoute>;
  /**
   * The day this board shows (ADR-0009) — `diagram.asOf` where it has one, and
   * today where it does not. The canvas always supplies it.
   *
   * Absent means **no time at all**: every element draws its stored phase and
   * every line is drawn, which is precisely what this projection did before
   * dates existed. That is what lets a test that is not about time call these
   * two functions without naming a day.
   */
  asOfDay?: string;
  /**
   * What a card says about a record another scope defines (ADR-0012 §3).
   *
   * A function rather than a map, so the caller decides what it is keyed on —
   * and it MUST hand back the same object until something about it changes,
   * because that identity is what keeps every card on the board out of a
   * re-render (see {@link ../nodes/nodeData.StandInNote}).
   *
   * Absent means no scope tree, which is a landscape opened on its own and
   * every canvas test.
   */
  noteFor?(elementId: ElementId): StandInNote | undefined;
  /**
   * What each card wears under the landscape's *Colour by* overlay
   * (ADR-0013), by element id. A map rather than a function for `noteFor`'s
   * reason inverted: the caller memoises it once, so every card that is not in
   * it compares equal and stays out of a re-render.
   */
  overlayMarks?: ReadonlyMap<ElementId, OverlayMark>;
  /** The cards the overlay fades rather than washes (ADR-0020). */
  overlayFaded?: ReadonlySet<ElementId>;
  /** Where it runs is drawn: the boundary stands further out, to hold the platforms' boxes and their names inside it. */
  deployment?: boolean;
}

/** How far an application's boundary stands out from its containers; a platform's box on its diagram stays inside it. */
export const BOUNDARY_PADDING = 56;
/** What the boundary adds while Where it runs is drawn: the room the platforms' boxes are padded into. */
export const DEPLOYMENT_ROOM = 72;
/**
 * What it adds below and at the sides: a platform's box names itself at its top, so
 * only the top needs the whole room. Grown as far on every side, the edge came down
 * over a box placed below the application (another application, half inside it).
 */
export const DEPLOYMENT_SIDE_ROOM = 24;

/** The boundary's padding round its containers on each side: wider while Where it runs is drawn, most at the top. */
export type BoundaryPadding = { top: number; right: number; bottom: number; left: number };
const padded = (top: number, sides: number): BoundaryPadding => ({ top, right: sides, bottom: sides, left: sides });
const BOUNDARY_MIN: Rect = { x: 0, y: 0, width: 520, height: 360 };

export function buildNodes(args: BuildGraphArgs, previous?: readonly ElementNode[]): ElementNode[] {
  const elementsById = new Map(args.model.elements.map((e) => [e.id, e]));
  const containerDiagramApps = new Set(
    args.model.diagrams
      .filter((d) => d.kind === 'container' && d.applicationElementId)
      .map((d) => d.applicationElementId as ElementId),
  );

  // What the card says it holds: only asked of a board that can go down.
  const insides = insidesOf(args.model, (id) => containerDiagramApps.has(id) || id === args.diagram.applicationElementId);

  const aspectConfig = aspectConfigFor(args.diagram);
  const componentView = isComponentView(args.diagram, (id) => elementsById.get(id));
  const sayType = roomToSayItsType(args.diagram, elementsById);
  const clearOfGrown = boxesClearOfGrownBoundary(args, elementsById);
  const nodes: ElementNode[] = [];
  for (const placement of placedNodes(args.diagram)) {
    const element = elementsById.get(placement.id);
    if (!element) continue;
    // Gone is gone: a board dated on or after the day an element's date says
    // it is retired does not draw it (ADR-0010). Its lines follow, below.
    if (args.asOfDay && isGoneOn(element, args.asOfDay)) continue;
    const isBoundary =
      args.diagram.kind === 'container' && args.diagram.applicationElementId === element.id;
    const figure = nodeFigure(element, placement.zone);
    const note = args.noteFor?.(element.id);
    const mark = args.overlayMarks?.get(element.id);
    const faded = args.overlayFaded?.has(element.id) === true;
    const rect = isBoundary
      ? boundaryRect(args.diagram, elementsById, args.deployment ? DEPLOYMENT_PADDING : BOUNDARY_PADDING)
      : clearOfGrown(sayType(element.id, placementRect(figure, placement)));
    nodes.push({
      id: element.id,
      // What a box looks like is the figure, not the kind (ADR-0012 §4): the
      // band a card sits in is what makes it a channel or a management tool.
      type: isBoundary ? 'applicationBoundary' : figure,
      position: { x: rect.x, y: rect.y },
      width: rect.width,
      height: rect.height,
      // Said here as well, or the push clears the card's handles: React Flow
      // takes a node without `measured` for one to measure afresh, and observes
      // it again only when it went from measured to not. A second push whose
      // store update runs just before the first's measure renders leaves it
      // unmeasured for good, and every line touching it paints nothing. A size
      // that does change is still read: the observer fires on the box, and its
      // answer always measures, whatever is said here.
      measured: { width: rect.width, height: rect.height },
      // The boundary is drawn first and so under every box, but over the lines: it is
      // no obstacle to them, and a line between two boxes outside would otherwise run
      // through its name. Only its head is filled; the rest lets the lines show.
      zIndex: 0,
      draggable: !args.readOnly,
      selectable: true,
      selected: args.selectedElementIds?.has(element.id) ?? false,
      domAttributes: DESCRIBED,
      data: {
        // The platform badge is the rows' opinion where nobody typed one
        // (ADR-0013); the same object where there is nothing to derive.
        element: withDerivedAspects(element, args.model),
        placement,
        readOnly: args.readOnly,
        aspectConfig,
        hasContainerDiagram:
          (element.kind === 'application' || element.kind === 'component') && containerDiagramApps.has(element.id),
        ...insideData(insides.get(element.id), isBoundary),
        ...c4Data(args.diagram, element, isBoundary, componentView),
        ...(isBoundary && !insides.has(element.id) ? { c4Empty: true } : {}),
        resizeLimits: {
          min: nodeMinSize(figure),
          max: nodeMaxSize(figure, placement.zone, args.diagram.geometry),
        },
        showLifecycle: args.showLifecycle ?? true,
        phase: args.asOfDay ? phaseAt(element, args.asOfDay) : element.lifecycle,
        ...(note !== undefined ? { note } : {}),
        ...(mark !== undefined ? { overlay: mark } : {}),
        ...(faded ? { overlayFaded: true as const } : {}),
      },
    });
  }
  // The boundary first, so every box is drawn over it (see its zIndex).
  const boundaryAt = nodes.findIndex((node) => node.type === 'applicationBoundary');
  if (boundaryAt > 0) nodes.unshift(...nodes.splice(boundaryAt, 1));
  return keepingUnchanged(withoutHelpOverContent(nodes), previous, sameNode);
}

/** What sits in each element that can be gone into: its containers' or components' names, a category's together. */
function insidesOf(model: DesignModel, open: (id: ElementId) => boolean): Map<ElementId, string[]> {
  const held = new Map<ElementId, DesignElement[]>();
  for (const element of model.elements) {
    if (element.kind !== 'component' || !element.parentId || !open(element.parentId)) continue;
    const list = held.get(element.parentId);
    if (list) list.push(element);
    else held.set(element.parentId, [element]);
  }
  const order = (a: string | undefined, b: string | undefined) => (a ?? '\uffff').localeCompare(b ?? '\uffff');
  return new Map([...held].map(([id, list]) => [id, [...list].sort((a, b) => order(a.category, b.category)).map((one) => one.name)]));
}

/** The count a card says, and the names it shows from close by, as one string so a derive compares it cheaply. */
function insideData(names: readonly string[] | undefined, isBoundary: boolean): Partial<ElementNodeData> {
  if (!names) return {};
  return { containerCount: names.length, ...(isBoundary ? {} : { inside: names.join('\n') }) };
}

/** What a box is on a container diagram: around the subject, or — inside a container — one of its components. */
function c4Data(diagram: DesignDiagram, element: DesignElement, isBoundary: boolean, componentView: boolean): Partial<ElementNodeData> {
  if (diagram.kind !== 'container') return {};
  const inside = element.kind === 'component' && element.parentId === diagram.applicationElementId;
  if (!isBoundary && !inside) return { c4Context: true };
  return componentView ? { c4Inner: true } : {};
}

/** The room the empty boundary's helper takes, in canvas units: under the boundary's head, centred. */
export const EMPTY_HELP = { width: 340, height: 170, head: 44, margin: 16 } as const;

/**
 * Where the empty boundary's helper would sit inside `boundary`, or nothing
 * when the boundary is too small to hold it whole below its head.
 */
export function emptyHelpRect(boundary: Rect): Rect | undefined {
  const width = Math.min(EMPTY_HELP.width, boundary.width - EMPTY_HELP.margin * 2);
  const room = boundary.height - EMPTY_HELP.head - EMPTY_HELP.margin;
  if (width < EMPTY_HELP.width * 0.75 || room < EMPTY_HELP.height) return undefined;
  return {
    x: boundary.x + (boundary.width - width) / 2,
    y: boundary.y + EMPTY_HELP.head + (room - EMPTY_HELP.height) / 2,
    width,
    height: EMPTY_HELP.height,
  };
}

const crosses = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The helper says what goes inside an empty boundary, and is only ever drawn
 * where it covers nothing: a boundary too small for it, or one with a box
 * placed where it would sit, is not empty to the eye, and text over a box's
 * name reads as a fault.
 */
function withoutHelpOverContent(nodes: ElementNode[]): ElementNode[] {
  const boundary = nodes.find((node) => node.data.c4Empty);
  if (!boundary) return nodes;
  const help = emptyHelpRect({ x: boundary.position.x, y: boundary.position.y, width: boundary.width ?? 0, height: boundary.height ?? 0 });
  const covered = help === undefined || nodes.some((node) => node !== boundary
    && crosses(help, { x: node.position.x, y: node.position.y, width: node.width ?? 0, height: node.height ?? 0 }));
  if (!covered) return nodes;
  const { c4Empty: _empty, ...data } = boundary.data;
  return nodes.map((node) => (node === boundary ? { ...node, data } : node));
}

/**
 * The application boundary always contains its components: its rect is the
 * union of the stored placement rect and the components' bounding box plus
 * padding. Dragging a component outside grows the boundary on the next derive.
 */
/** The boundary's padding while Where it runs is drawn. */
const DEPLOYMENT_PADDING = padded(BOUNDARY_PADDING + DEPLOYMENT_ROOM, BOUNDARY_PADDING + DEPLOYMENT_SIDE_ROOM);
/** What a box outside the application keeps from the grown boundary. */
const CLEAR_OF_BOUNDARY = 16;

/**
 * A box outside the application, moved clear of its boundary while Where it runs
 * grows it, on screen only: a box placed against the boundary was otherwise half
 * inside it, read as part of the application. It moves straight out from the side
 * it stands beyond; one the plain boundary already covers is left where it is.
 */
function boxesClearOfGrownBoundary(args: BuildGraphArgs, elementsById: Map<ElementId, DesignElement>): (rect: Rect) => Rect {
  if (args.diagram.kind !== 'container' || !args.deployment) return (rect) => rect;
  const plain = boundaryRect(args.diagram, elementsById);
  const grown = boundaryRect(args.diagram, elementsById, DEPLOYMENT_PADDING);
  const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  return (rect) => {
    if (!meets(rect, grown) || meets(rect, plain)) return rect;
    if (rect.y >= plain.y + plain.height) return { ...rect, y: grown.y + grown.height + CLEAR_OF_BOUNDARY };
    if (rect.y + rect.height <= plain.y) return { ...rect, y: grown.y - CLEAR_OF_BOUNDARY - rect.height };
    if (rect.x >= plain.x + plain.width) return { ...rect, x: grown.x + grown.width + CLEAR_OF_BOUNDARY };
    return { ...rect, x: grown.x - CLEAR_OF_BOUNDARY - rect.width };
  };
}

export function boundaryRect(
  diagram: DesignDiagram,
  elementsById: Map<ElementId, DesignElement>,
  padding: number | BoundaryPadding = BOUNDARY_PADDING,
): Rect {
  const appId = diagram.applicationElementId;
  const appPlacement = placedNodes(diagram).find((p) => p.id === appId);
  const stored: Rect = {
    x: appPlacement?.x ?? 0,
    y: appPlacement?.y ?? 0,
    width: appPlacement?.width ?? BOUNDARY_MIN.width,
    height: appPlacement?.height ?? BOUNDARY_MIN.height,
  };
  const componentRects = placedNodes(diagram)
    .filter((p) => {
      const element = elementsById.get(p.id);
      return element?.kind === 'component' && element.parentId === appId;
    })
    .map((p) => placementRect('component', p));
  if (componentRects.length === 0) return stored;
  const pad = typeof padding === 'number' ? padded(padding, padding) : padding;
  const union = unionRects(componentRects) as Rect;
  const componentsBox = {
    x: union.x - pad.left, y: union.y - pad.top,
    width: union.width + pad.left + pad.right, height: union.height + pad.top + pad.bottom,
  };
  return unionRects([stored, componentsBox]) as Rect;
}

/**
 * A box on a container diagram says its name and its type, whatever size it was
 * placed at: an actor placed as a low tile on a landscape would have no room for
 * [Person]. Lines attach to the same rectangle.
 */
function roomToSayItsType(diagram: DesignDiagram, elementsById: ReadonlyMap<ElementId, DesignElement>): (id: ElementId, rect: Rect) => Rect {
  if (diagram.kind !== 'container') return (_id, rect) => rect;
  const stored = new Map<string, Rect>();
  for (const placement of placedNodes(diagram)) {
    const element = elementsById.get(placement.id);
    if (element && element.id !== diagram.applicationElementId) stored.set(element.id, placementRect(nodeFigure(element, placement.zone), placement));
  }
  const drawn = containerBoxes(stored);
  return (id, rect) => drawn.get(id) ?? rect;
}

export type FloatingEdgeModel = Edge<FloatingEdgeData>;

/** What a line on a container diagram carries beyond the rest: its number, and that it reaches only the application. */
function c4LineData(number: number | undefined, subject: ElementId | undefined, sourceId: ElementId, targetId: ElementId): Partial<FloatingEdgeData> {
  return {
    ...(number !== undefined ? { number } : {}),
    ...(subject !== undefined && (sourceId === subject || targetId === subject) ? { unlanded: true } : {}),
  };
}

/** A container diagram's lines by number, in the order the model keeps them: the same numbers as its Lines list. */
function lineNumbers(numbered: boolean, ids: readonly string[]): ReadonlyMap<string, number> {
  return new Map(numbered ? ids.map((id, index) => [id, index + 1] as const) : []);
}

export function buildEdges(
  args: BuildGraphArgs, previous?: readonly FloatingEdgeModel[],
): FloatingEdgeModel[] {
  const elementsById = new Map(args.model.elements.map((e) => [e.id, e]));
  // What the board draws on this day: placed, and not gone (see buildNodes).
  const placed = new Set(placedNodes(args.diagram)
    .map((p) => p.id)
    .filter((id) => {
      const element = elementsById.get(id);
      return element !== undefined && !(args.asOfDay && isGoneOn(element, args.asOfDay));
    }));
  const routes = new Map(
    edgeRoutesOf(args.diagram).map((route) => [route.relationId, route]),
  );
  // Live rects for every placed node, using the SAME geometry as buildNodes
  // (boundary union → boundaryRect, otherwise the placement rect). Feeds the
  // anchor slotter so edges sharing a node side fan out; re-derived on every
  // commit — including drags — so the slots stay live.
  const rectById = new Map<ElementId, Rect>();
  const sayType = roomToSayItsType(args.diagram, elementsById);
  for (const placement of placedNodes(args.diagram)) {
    const element = elementsById.get(placement.id);
    if (!element) continue;
    const isBoundary =
      args.diagram.kind === 'container' && args.diagram.applicationElementId === element.id;
    rectById.set(
      element.id,
      isBoundary
        ? boundaryRect(args.diagram, elementsById)
        : sayType(element.id, placementRect(nodeFigure(element, placement.zone), placement)),
    );
  }
  // Where an interface lands on this diagram, and therefore what it does NOT
  // draw to the boundary (ADR-0013). Both answers are the model's; on any view
  // that is not a container diagram they are empty and nothing changes.
  const landed = landedInterfaces(args.model.relations, (id) => elementsById.get(id), args.diagram, placed);
  const endOf = (id: ElementId) => hoistedEnd((held) => elementsById.get(held), args.diagram, id);
  // Whose window a line has on a dated board: its own, or — a landing with
  // none — its interface's (model/liveness.ts).
  const inWindow = windowOnDay(args.model, args.asOfDay);
  // Resolve what each edge DRAWS first, because the slot fan below must only see
  // the edges that will use it.
  const drawn: {
    connection: (typeof args.model.relations)[number];
    sourceId: ElementId;
    targetId: ElementId;
    route: EdgeRoute | undefined;
    stored: EdgeRoute | undefined;
  }[] = [];
  for (const connection of args.model.relations) {
    // Only a flow is a line (ADR-0012 §5). The rows that join an application
    // to what runs it or what it uses are never drawn (ADR-0013): a platform
    // on a board is a card, and its page is where those rows are listed —
    // eleven applications hosted on one cluster is eleven lines to one chip.
    if (!isFlow(connection)) continue;
    // The interface is drawn where it lands, or at the boundary, never both.
    if (landed.has(connection.id)) continue;
    // A container of another application draws at that application's box, the
    // way the membership already hoists it — so one row appears on both
    // diagrams, each hoisting the far end. Both ends hoisting to the same box
    // is a row that says nothing here, and is not drawn: lines are never added
    // to reduce ambiguity.
    const sourceId = endOf(connection.sourceId);
    const targetId = endOf(connection.targetId);
    if (sourceId === targetId) continue;
    if (!placed.has(sourceId) || !placed.has(targetId)) continue;
    // A line with a window of its own is drawn only inside it: the sync and the
    // façade of a hybrid run are there for the months they are there for, and
    // gone on a board dated after the cutover (ADR-0009). A landing with no
    // window is drawn inside its interface's, so dating the application line
    // dates where it lands (ADR-0013). A line with no window at all follows
    // its ends, which the `placed` check above already does.
    if (!inWindow(connection)) continue;
    const stored = routes.get(connection.id);
    // Suppressed only for router output, and only while its node moves.
    //
    // A MANUAL route keeps its waypoints AND its chip through the drag. Dropping
    // them would fight the never-replace-a-human's-geometry rule at the one moment
    // the user is watching it, on exactly the edges where they placed the bends
    // deliberately — and throwing a hand-positioned chip to the path midpoint for
    // the duration of a drag is a louder flicker than the shape change this avoids.
    // The cost is that a manual route kinks in mid-air while the node travels.
    // That is stored geometry visibly going stale, which is honest: the drop
    // reroute is not going to touch it either.
    //
    // A PREVIEWED route pre-empts all of that: it is geometry for where the card
    // actually is, so there is nothing stale to hide.
    const preview = args.previewRoutes?.get(connection.id);
    const suppressed =
      preview === undefined &&
      isAutoRoute(stored) &&
      (args.draggingElementIds?.has(connection.sourceId) ||
        args.draggingElementIds?.has(connection.targetId));
    drawn.push({ connection, sourceId, targetId, stored, route: preview ?? (suppressed ? undefined : stored) });
  }
  // Only the edges that draw WITHOUT bends take a slot. A routed edge attaches
  // where its first leg arrives (`routeEndAnchor`) and never reads `anchors`, so
  // counting it in the fan pushed the straight edges next to it off the side's
  // centre for a neighbour that was not there.
  //
  // The attach sides come from the STORED row: they are constraints the user set,
  // which a preview carries verbatim and a suppression must not hide.
  const anchorInputs = drawn
    .filter(({ route }) => (route?.waypoints.length ?? 0) === 0)
    .map(({ connection, sourceId, targetId, stored, route }) => ({
      id: connection.id,
      sourceId,
      targetId,
      ...routeSides(stored ?? route),
    }));
  const anchorsById = assignEdgeAnchors(anchorInputs, rectById);

  // Which end of a line may be grabbed on a container diagram (ADR-0013). An
  // interface's boundary end is grabbed to land it and a landing's own end is
  // grabbed to move it; the FAR end of either is the other application's, and
  // dragging it would re-end the functional line, which is never what the
  // gesture means. Anywhere else, both ends as before.
  const subject = args.diagram.kind === 'container' ? args.diagram.applicationElementId : undefined;
  const grabbable = (connection: (typeof args.model.relations)[number]): boolean | 'source' | 'target' => {
    if (args.readOnly) return false;
    if (subject === undefined) return true;
    const own = (id: ElementId) => {
      const element = elementsById.get(id);
      return element?.kind === 'component' && element.parentId === subject;
    };
    const end = connection.refines !== undefined ? own : (id: ElementId) => id === subject;
    if (end(connection.sourceId)) return 'source';
    if (end(connection.targetId)) return 'target';
    return true;
  };

  const edges: FloatingEdgeModel[] = [];
  const numbers = lineNumbers(args.diagram.kind === 'container', drawn.map((one) => one.connection.id));
  for (const { connection, sourceId, targetId, route, stored } of drawn) {
    // Resolve the stroke once and reuse it for the arrowheads, so a custom edge
    // colour tints the line and its markers together (plan D1). NULL falls back
    // to the theme token exactly as before.
    const stroke = resolveEdgeStroke(connection.color, args.edgeColor);
    const marker = { type: MarkerType.ArrowClosed, width: 16, height: 16, color: stroke };
    const heads = resolveArrowheads(connection);
    edges.push({
      id: connection.id,
      type: 'floating',
      source: sourceId,
      target: targetId,
      selected: args.selectedConnectionIds?.has(connection.id) ?? false,
      reconnectable: grabbable(connection),
      ariaLabel: lineName(args, connection, elementsById),
      markerEnd: heads.end ? marker : undefined,
      markerStart: heads.start ? marker : undefined,
      data: {
        label: connection.label,
        protocol: connection.protocol,
        ...c4LineData(numbers.get(connection.id), subject, sourceId, targetId),
        isBidirectional: connection.isBidirectional,
        color: connection.color,
        lineStyle: connection.lineStyle,
        routing: connection.routing,
        waypoints: route?.waypoints ?? [],
        labelPosition: route?.labelPosition,
        // No stored route resolves to `manual` too, which is right: an edge with
        // no bends has no handles to hide and no corners to round either way.
        // Reads from the STORED route, not the suppressed one: a suppressed edge
        // is still an auto route, it is just not drawing its bends this instant.
        // A previewed route is router output and therefore `auto`, which is what
        // makes the preview draw at the SAME corner radius the drop will — the
        // radius changing at the drop would be the snap in miniature.
        routeSource: routeSource(route ?? stored),
        anchors: anchorsById.get(connection.id),
        // The same stored constraints the slot fan above was given, for the
        // routed branch (anchor on the side) and the side marker.
        ...routeSides(stored ?? route),
      },
    });
  }
  // The replaces mark (ADR-0010): from an element to its successor when both
  // are on the board, under the lifecycle toggle with the badges, so a board
  // with the toggle off looks exactly as it did. Not a connection — nothing
  // in the model has its id — so it cannot be selected, reconnected or routed,
  // and it takes no slot in the fan above.
  if (args.showLifecycle ?? true) {
    const stroke = args.edgeColor;
    for (const element of args.model.elements) {
      if (!element.successorId || !placed.has(element.id) || !placed.has(element.successorId)) continue;
      edges.push({
        id: `replaces:${element.id}:${element.successorId}`,
        type: 'floating',
        source: element.id,
        target: element.successorId,
        selectable: false,
        focusable: false,
        reconnectable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: stroke },
        data: {
          label: args.replacesLabel,
          isBidirectional: false,
          lineStyle: 'dotted',
          waypoints: [],
          routeSource: 'manual',
        },
      });
    }
  }
  return keepingUnchanged(edges, previous, sameEdge);
}

/** Sizes used by ELK and the boundary: explicit placement size or the figure's default. */
export function nodeSizeOf(element: DesignElement, diagram: DesignDiagram): {
  width: number;
  height: number;
} {
  const placement = placedNodes(diagram).find((p) => p.id === element.id);
  return placementSize(nodeFigure(element, placement?.zone), placement);
}

// --- keeping the objects that did not change ---------------------------------

/**
 * The derive is a projection, so it naturally builds a fresh object for every
 * node and every edge on every commit — and a fresh `data` literal is what
 * `React.memo` on the seven node components and on the edge compares against.
 * The result was that typing one character into an inspector re-rendered every
 * box on the board, because every box was handed a new object saying exactly
 * what the old one said.
 *
 * So the projection is built as before and then reconciled against what the
 * canvas last drew: a row that says the same thing keeps the object it already
 * had, and a list in which nothing moved comes back as the list itself, so the
 * push into React Flow does not happen either.
 *
 * The comparisons below are by IDENTITY wherever the model supplies the value —
 * the element, the placement, the aspect columns, a stored route's waypoints —
 * because the reducer keeps those stable (ADR-0002) and `fromDiagram` carries
 * that across the array boundary. Only the values this file computes fresh each
 * time, the rects and the slotted anchors, are compared by value.
 */
function keepingUnchanged<T extends { id: string }>(
  built: T[], previous: readonly T[] | undefined, same: (held: T, next: T) => boolean,
): T[] {
  if (!previous || previous.length === 0) return built;
  const held = new Map(previous.map((row) => [row.id, row]));
  for (let n = 0; n < built.length; n++) {
    const before = held.get(built[n].id);
    if (before && same(before, built[n])) built[n] = before;
  }
  const unmoved =
    built.length === previous.length && built.every((row, n) => row === previous[n]);
  return unmoved ? (previous as T[]) : built;
}

/**
 * Where a card's keys are said. React Flow writes the sentence — ours, from
 * `ariaLabelConfig` on the canvas — into a hidden element for every board, but
 * with its own keyboard handling off (`disableKeyboardA11y`, because the
 * keymap owns the arrows) it stops pointing the cards at it; a line still is.
 * The id is React Flow's for a board with no `id` of its own, which is every
 * board here; `SolutionDesignEditor.keyboard.test.tsx` reads it back.
 */
const DESCRIBED = { 'aria-describedby': 'react-flow__node-desc-1' } as const;

function sameNode(held: ElementNode, next: ElementNode): boolean {
  return (
    held.type === next.type &&
    held.position.x === next.position.x &&
    held.position.y === next.position.y &&
    held.width === next.width &&
    held.height === next.height &&
    held.zIndex === next.zIndex &&
    held.draggable === next.draggable &&
    held.selectable === next.selectable &&
    held.selected === next.selected &&
    sameNodeData(held.data, next.data)
  );
}

function sameNodeData(held: ElementNodeData, next: ElementNodeData): boolean {
  return (
    held.element === next.element &&
    held.placement === next.placement &&
    held.readOnly === next.readOnly &&
    held.aspectConfig === next.aspectConfig &&
    held.hasContainerDiagram === next.hasContainerDiagram &&
    held.containerCount === next.containerCount &&
    held.inside === next.inside &&
    held.c4Context === next.c4Context &&
    held.c4Empty === next.c4Empty &&
    held.c4Inner === next.c4Inner &&
    held.showLifecycle === next.showLifecycle &&
    held.phase === next.phase &&
    // By identity: see `StandInNote`. The supplier holds one object per record
    // and replaces it only when the tree changes, so this costs one comparison
    // rather than two string compares per card per derive.
    held.note === next.note &&
    held.overlay === next.overlay &&
    held.overlayFaded === next.overlayFaded &&
    held.resizeLimits.min.width === next.resizeLimits.min.width &&
    held.resizeLimits.min.height === next.resizeLimits.min.height &&
    held.resizeLimits.max.width === next.resizeLimits.max.width &&
    held.resizeLimits.max.height === next.resizeLimits.max.height
  );
}

/** A line's accessible name: where it runs, in the host's words, and its label. */
function lineName(
  args: BuildGraphArgs,
  connection: { sourceId: ElementId; targetId: ElementId; label?: string },
  elementsById: ReadonlyMap<ElementId, { name: string }>,
): string | undefined {
  if (!args.lineName) return undefined;
  const nameOf = (id: ElementId) => elementsById.get(id)?.name ?? id;
  const route = args.lineName(nameOf(connection.sourceId), nameOf(connection.targetId));
  return connection.label ? `${route}: ${connection.label}` : route;
}

function sameEdge(held: FloatingEdgeModel, next: FloatingEdgeModel): boolean {
  return (
    held.type === next.type &&
    held.source === next.source &&
    held.target === next.target &&
    held.selected === next.selected &&
    held.reconnectable === next.reconnectable &&
    held.ariaLabel === next.ariaLabel &&
    sameMarker(held.markerEnd, next.markerEnd) &&
    sameMarker(held.markerStart, next.markerStart) &&
    sameEdgeData(held.data, next.data)
  );
}

function sameEdgeData(held?: FloatingEdgeData, next?: FloatingEdgeData): boolean {
  if (!held || !next) return held === next;
  return (
    held.label === next.label &&
    held.protocol === next.protocol &&
    held.number === next.number &&
    held.unlanded === next.unlanded &&
    held.isBidirectional === next.isBidirectional &&
    held.color === next.color &&
    held.lineStyle === next.lineStyle &&
    held.routing === next.routing &&
    held.routeSource === next.routeSource &&
    held.sourceSide === next.sourceSide &&
    held.targetSide === next.targetSide &&
    // The stored route's own array where there is one, and a fresh empty array
    // where there is not — so identity answers the first case and the length
    // answers the second.
    (held.waypoints === next.waypoints ||
      ((held.waypoints?.length ?? 0) === 0 && (next.waypoints?.length ?? 0) === 0)) &&
    held.labelPosition === next.labelPosition &&
    sameAnchors(held.anchors, next.anchors)
  );
}

function sameAnchors(held?: EdgeAnchors, next?: EdgeAnchors): boolean {
  if (!held || !next) return held === next;
  return (
    held.sourceX === next.sourceX &&
    held.sourceY === next.sourceY &&
    held.sourcePosition === next.sourcePosition &&
    held.targetX === next.targetX &&
    held.targetY === next.targetY &&
    held.targetPosition === next.targetPosition
  );
}

/** React Flow's marker: our own literal, so four fields rather than a reference. */
function sameMarker(held: FloatingEdgeModel['markerEnd'], next: FloatingEdgeModel['markerEnd']): boolean {
  if (!held || !next) return held === next;
  if (typeof held === 'string' || typeof next === 'string') return held === next;
  return (
    held.type === next.type &&
    held.width === next.width &&
    held.height === next.height &&
    held.color === next.color
  );
}

/**
 * Whether a line's window holds the board's day: every line on an undated
 * board, and on a dated one the rules of `model/liveness.ts` — built once per
 * pass, not once per line.
 */
function windowOnDay(model: DesignModel, day: string | undefined): (relation: DesignModel['relations'][number]) => boolean {
  if (!day) return () => true;
  const live = livenessOf(model);
  return (relation) => live.windowHolds(relation, day);
}
