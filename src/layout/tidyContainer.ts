// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A container diagram as an architect draws it: the people above the
 * application, what is outside it below, and inside its boundary a band per
 * layer, a block per category in it.
 */
import { nodeFigure } from '../model/kinds';
import { containerBoxSize, placedNodes, placementSize } from '../model/placement';
import type { DesignDiagram, DesignElement, DesignModel, ElementId, PlacedNode, Rect } from '../model/types';
import { arrange, type ArrangeBox, type ArrangeCluster, type ArrangeLink, type ArrangeOptions } from './arrange';
import { asCategory, layerOf, layersOf, placesLayers } from '../model/categories';
import { LAYER_NAME_ROOM, PLACED_PAD } from './categoryLayers';

/**
 * What the boundary keeps round its containers: what it is drawn with at the
 * least (`BOUNDARY_PADDING` in `editor/graph.ts`), so the stored rect and the
 * drawn one are the same, and its name has the head of it.
 */
export const BOUNDARY_PAD = { top: 56, right: 56, bottom: 56, left: 56 } as const;
/** …and at the side where its layers say their names. */
const NAMED_PAD = { ...BOUNDARY_PAD, left: LAYER_NAME_ROOM + 12 } as const;
/** The boundary round containers that stand in named rows. */
export const layeredBoundary = ({ x, y, width, height }: Rect): Rect => ({
  x: x - NAMED_PAD.left, y: y - NAMED_PAD.top, width: width + NAMED_PAD.left + NAMED_PAD.right, height: height + NAMED_PAD.top + NAMED_PAD.bottom,
});
/** Room for what an empty boundary says, and for the first few to land in it. */
const EMPTY = { width: 620 - 112, height: 400 - 112 } as const;
const EMPTY_ID = 'empty:';

export interface ContainerTask {
  model: DesignModel;
  diagram: DesignDiagram;
  links: readonly ArrangeLink[];
  options: ArrangeOptions;
  /** The boundary's contents keep their arrangement, and its place. */
  contentsWhole: boolean;
  boundaryStays: boolean;
}

export function layOutContainers(task: ContainerTask): PlacedNode[] {
  const { diagram, model, contentsWhole } = task;
  // Mixed is groups across and what is in them down, and an application's inside has no
  // groups to set side by side: it reads as it does when nobody has said (`auto`).
  const options: ArrangeOptions = task.options.within ? { direction: 'either', gap: task.options.gap } : task.options;
  const elements = new Map(model.elements.map((element) => [element.id, element]));
  const placed = placedNodes(diagram);
  const boundary = placed.find((placement) => placement.id === diagram.applicationElementId);
  const inside = (id: ElementId) => {
    const element = elements.get(id);
    return element?.kind === 'component' && element.parentId === diagram.applicationElementId;
  };
  const known = placed.flatMap((placement) => {
    const element = elements.get(placement.id);
    return element && placement !== boundary ? [{ placement, element }] : [];
  });
  const boxes: ArrangeBox[] = known.filter(({ placement }) => !inside(placement.id)).map(({ placement, element }) => ({
    ...drawnBox(element, placement),
    // With no application to stand round, everybody is on the board alike.
    ...(boundary ? { side: element.kind === 'actor' ? 'before' as const : 'after' as const } : {}),
  }));
  const contents = known.filter(({ placement }) => inside(placement.id));
  const clusters: ArrangeCluster[] = [];
  let banded = false;
  if (!boundary) boxes.push(...contents.map(({ element, placement }) => drawnBox(element, placement)));
  else if (contentsWhole) boxes.push({ id: boundary.id, ...placementSize('application', boundary) });
  else {
    const owner = elements.get(boundary.id);
    const held = placesLayers(owner) && contents.length > 0 ? placedContents(owner as DesignElement, contents) : contentsOf(boundary.id, contents, options.direction !== 'across');
    boxes.push(...held.boxes);
    clusters.push(...held.clusters);
    banded = held.banded;
  }
  const laid = arrange({ boxes, clusters, links: contentsWhole && boundary ? liftedTo(boundary.id, task.links, inside) : task.links }, {
    ...options,
    // Bands are rows, and the reading is from the people down, unless a person asked for another.
    // Layers somebody put in rows are rows, whichever way the rest of the reading runs.
    direction: (banded && options.direction === 'either') || clusters.some((cluster) => cluster.place) ? 'down' : options.direction,
  });

  const rect = boundary && (laid.clusters.get(boundary.id) ?? { ...(laid.boxes.get(boundary.id) ?? boundary), ...placementSize('application', boundary) });
  const shift = task.boundaryStays && boundary && rect ? { x: boundary.x - rect.x, y: boundary.y - rect.y } : { x: 0, y: 0 };
  return placed.map((placement) => {
    if (placement === boundary && rect) return { ...placement, x: rect.x + shift.x, y: rect.y + shift.y, width: rect.width, height: rect.height };
    if (contentsWhole && boundary && rect && inside(placement.id)) {
      return { ...placement, x: placement.x + rect.x + shift.x - boundary.x, y: placement.y + rect.y + shift.y - boundary.y };
    }
    const spot = laid.boxes.get(placement.id);
    return spot ? { ...placement, x: spot.x + shift.x, y: spot.y + shift.y } : placement;
  });
}

/** At the size it is drawn, or a person given its landscape height is drawn over the box below it. */
function drawnBox(element: DesignElement, placement: PlacedNode): ArrangeBox {
  return { id: element.id, ...containerBoxSize(nodeFigure(element, placement.zone), placement) };
}

/** A line to a container is a line to the application, while the application is one box. */
function liftedTo(boundary: ElementId, links: readonly ArrangeLink[], inside: (id: ElementId) => boolean): ArrangeLink[] {
  const end = (id: ElementId) => (inside(id) ? boundary : id);
  return links.map((link) => ({ ...link, source: end(link.source), target: end(link.target) }));
}

/** What stands inside the boundary of an application that says where its layers are: a cluster each, and one for each block in them. */
function placedContents(owner: DesignElement, contents: readonly { placement: PlacedNode; element: DesignElement }[]): { boxes: ArrangeBox[]; clusters: ArrangeCluster[]; banded: boolean } {
  const layers = layersOf(owner, contents.map(({ element }) => element.category));
  const blocky = new Set(layers.filter((layer) => layer.blocks.length > 0).map((layer) => layer.name));
  const placeIn = <T extends { row: number }>(items: readonly T[], item: T) => ({ row: item.row, at: items.filter((other) => other.row === item.row).indexOf(item) });
  return {
    banded: true,
    boxes: contents.map(({ element, placement }) => {
      const category = asCategory(element.category ?? '');
      return { ...drawnBox(element, placement), cluster: blocky.has(layerOf(category)) ? `block:${category}` : `layer:${category}` };
    }),
    clusters: [
      { id: owner.id, padding: BOUNDARY_PAD },
      ...layers.flatMap((layer): ArrangeCluster[] => [
        { id: `layer:${layer.name}`, parent: owner.id, padding: PLACED_PAD.layer, place: placeIn(layers, layer) },
        ...layer.blocks.map((block) => ({ id: `block:${block.category}`, parent: `layer:${layer.name}`, padding: PLACED_PAD.block, place: placeIn(layer.blocks, block) })),
      ]),
    ],
  };
}

/**
 * What stands inside the boundary. A cluster per category, in the band of its
 * layer, once two categories have members and at least half of the containers
 * say theirs; the ones that say nothing are a band of their own. Otherwise the
 * containers alone, laid out by their lines.
 */
function contentsOf(
  boundary: ElementId, contents: readonly { placement: PlacedNode; element: DesignElement }[], named: boolean,
): { boxes: ArrangeBox[]; clusters: ArrangeCluster[]; banded: boolean } {
  if (contents.length === 0) return { boxes: [{ id: EMPTY_ID, ...EMPTY, cluster: boundary }], clusters: [{ id: boundary, padding: BOUNDARY_PAD }], banded: false };
  const categoryOf = (element: DesignElement) => asCategory(element.category ?? '');
  const layers = new Set(contents.flatMap(({ element }) => (categoryOf(element) ? [layerOf(categoryOf(element))] : [])));
  const say = contents.filter(({ element }) => categoryOf(element)).length;
  const categories = new Set(contents.map(({ element }) => categoryOf(element)));
  const banded = [...categories].filter(Boolean).length >= 2 && say * 2 >= contents.length;
  const clusterOf = (element: DesignElement) => (banded ? `block:${categoryOf(element)}` : boundary);
  return {
    banded,
    boxes: contents.map(({ element, placement }) => ({ ...drawnBox(element, placement), cluster: clusterOf(element) })),
    clusters: [
      // The bands say their name at their head, and are drawn only where every container is in one.
      { id: boundary, padding: banded && named && layers.size >= 2 && say === contents.length ? NAMED_PAD : BOUNDARY_PAD },
      ...(banded ? [...categories].map((category) => ({
        id: `block:${category}`, parent: boundary, band: layerOf(category), padding: { top: 0, right: 0, bottom: 0, left: 0 },
      })) : []),
    ],
  };
}
