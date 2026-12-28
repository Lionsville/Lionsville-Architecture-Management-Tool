// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The landscape in the middle of a layer 7 board: its applications, their
 * domain groups, and the board that is left when both have found their place.
 */
import { nodeFigure } from '../model/kinds';
import { domainGroupRectMap, placementSize } from '../model/placement';
import { BAND_AXIS, RESIZABLE_ZONES, zoneRect } from '../model/zones';
import type { DesignElement, DomainGroupRect, ElementId, PlacedNode, Rect, ResizableZone } from '../model/types';
import { arrange, type ArrangeAnchor, type ArrangeInput, type ArrangeLink, type ArrangeOptions, type Arrangement } from './arrange';
import { settleBoard, type BoardLayout } from './settleBoard';

/**
 * Breathing room between a domain-group box and its members. Extra at the top,
 * so members sit clear of the group's label, a pill drawn over the top border.
 */
export const GROUP_PAD = { top: 36, left: 20, right: 20, bottom: 20 } as const;

/** What the landscape keeps from the bands beside it, for as many lines as run between them. */
const INSET = { least: 36, most: 120, name: 40 } as const;

export interface LandscapeTask {
  /** The landscape's own members, on their board's ids. */
  placements: readonly PlacedNode[];
  elements: ReadonlyMap<ElementId, DesignElement>;
  geometry: BoardLayout | undefined;
  links: readonly ArrangeLink[];
  /** Which band each of the others stands in: a line to one pulls that way. */
  bands: ReadonlyMap<ElementId, ResizableZone>;
  /** The least the board may be for its bands to hold their members. */
  bandsNeed: { width: number; height: number };
  /** The least the board may be for its bands to be as deep as their rows are. */
  leastBoard: { width: number; height: number };
  options: ArrangeOptions;
}

export interface LandscapeResult {
  placements: PlacedNode[];
  domainGroups: DomainGroupRect[];
  canvas: { width: number; height: number };
}

const EDGE_OF: Record<ResizableZone, ArrangeAnchor['edge']> = {
  actors: 'top', management: 'bottom', inputChannels: 'left', externalSystems: 'right',
};

const boxOf = (task: Pick<LandscapeTask, 'elements'>, placement: PlacedNode) =>
  placementSize(nodeFigure(task.elements.get(placement.id) as DesignElement, placement.zone), placement);

export function boundsOf(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x, y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}

function padded(rect: Rect): Rect {
  return {
    x: rect.x - GROUP_PAD.left, y: rect.y - GROUP_PAD.top,
    width: rect.width + GROUP_PAD.left + GROUP_PAD.right, height: rect.height + GROUP_PAD.top + GROUP_PAD.bottom,
  };
}

/** The members of each group, the groups by id; the loose ones under no name. */
function byGroup(placements: readonly PlacedNode[]): { groups: Map<string, PlacedNode[]>; loose: PlacedNode[] } {
  const groups = new Map<string, PlacedNode[]>();
  for (const group of [...new Set(placements.flatMap((placement) => placement.group ?? []))].sort()) groups.set(group, []);
  const loose: PlacedNode[] = [];
  for (const placement of placements) (placement.group ? groups.get(placement.group) ?? loose : loose).push(placement);
  return { groups, loose };
}

/** Everything free: groups packed, members inside them, loose applications by what they talk to. */
export function layOutLandscape(task: LandscapeTask): LandscapeResult {
  const { groups } = byGroup(task.placements);
  const laid = arrange({
    boxes: task.placements.map((placement) => ({ id: placement.id, ...boxOf(task, placement), ...(placement.group ? { cluster: placement.group } : {}) })),
    clusters: [...groups.keys()].map((id) => ({ id, padding: GROUP_PAD })),
    links: task.links,
    anchors: anchorsOf(task),
  }, task.options);
  const { canvas, offset } = boardFor(laid, task, 'tidyLandscape');
  return {
    placements: task.placements.map((placement) => at(placement, laid.boxes.get(placement.id), offset)),
    domainGroups: [...groups.keys()].flatMap((id) => {
      const rect = laid.clusters.get(id);
      return rect ? [{ id, ...rect, x: rect.x + offset.x, y: rect.y + offset.y }] : [];
    }),
    canvas,
  };
}

/**
 * The boxes of the groups are placed and what is inside them is not touched:
 * each group is one box at the size it has, and its members ride along with
 * it — the translation `moveDomainGroup` makes when a person drags one.
 *
 * A group with no rect of its own is normal: a group exists as soon as a
 * placement names it, and its rect only once a Tidy or a drag wrote one. Its
 * members' bounds stand in for it.
 */
export function layOutGroupsWhole(task: LandscapeTask): LandscapeResult {
  const { groups, loose } = byGroup(task.placements);
  const stored = domainGroupRectMap(task.geometry?.groups);
  const boxes = new Map([...groups].map(([id, members]) => {
    const rect = stored.get(id);
    return [id, rect && rect.width > 0 && rect.height > 0
      ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      : padded(boundsOf(members.map((member) => ({ x: member.x, y: member.y, ...boxOf(task, member) }))) as Rect)] as const;
  }));
  const leaf = (group: string) => `group:${group}`;
  const leafOf = new Map<ElementId, string>([...groups].flatMap(([id, members]) => members.map((member) => [member.id, leaf(id)] as const)));
  const input: ArrangeInput = {
    boxes: [
      ...[...boxes].map(([id, { width, height }]) => ({ id: leaf(id), width, height })),
      ...loose.map((placement) => ({ id: placement.id, ...boxOf(task, placement) })),
    ],
    links: task.links.map((link) => ({ ...link, source: leafOf.get(link.source) ?? link.source, target: leafOf.get(link.target) ?? link.target })),
    anchors: anchorsOf(task),
  };
  const laid = arrange(input, task.options);
  const { canvas, offset } = boardFor(laid, task, 'tidyLandscape/groups whole');
  const domainGroups = [...boxes].map(([id, box]) => {
    const spot = laid.boxes.get(leaf(id)) ?? box;
    return { id, x: spot.x + offset.x, y: spot.y + offset.y, width: box.width, height: box.height };
  });
  const moved = new Map(domainGroups.map((group) => {
    const box = boxes.get(group.id) as Rect;
    return [group.id, { x: group.x - box.x, y: group.y - box.y }];
  }));
  return {
    placements: task.placements.map((placement) => {
      const by = placement.group ? moved.get(placement.group) : undefined;
      return by ? { ...placement, x: placement.x + by.x, y: placement.y + by.y } : at(placement, laid.boxes.get(placement.id), offset);
    }),
    domainGroups,
    canvas,
  };
}

/**
 * The groups stay where the person put them and only their members are laid out
 * again, each box following in size. A loose application stays too: with the
 * boxes fixed there is nowhere to move it without walking over one. A group
 * with no rect yet stands where its members do.
 */
export function layOutInsideGroups(task: LandscapeTask): LandscapeResult {
  const { groups, loose } = byGroup(task.placements);
  const stored = domainGroupRectMap(task.geometry?.groups);
  const placements: PlacedNode[] = [...loose];
  const domainGroups: DomainGroupRect[] = [];
  for (const [id, members] of groups) {
    const corner = stored.get(id) ?? padded(boundsOf(members.map((member) => ({ x: member.x, y: member.y, width: 0, height: 0 }))) as Rect);
    const laid = layOutGroup(task, id, members, corner);
    placements.push(...laid.placements);
    domainGroups.push(laid.rect);
  }
  return { placements, domainGroups, canvas: boardRound(placements, domainGroups, task, 'tidyLandscape/groups pinned') };
}

/** Nothing in the landscape moves; the board and its bands are fitted round it. */
export function leaveLandscape(task: LandscapeTask): LandscapeResult {
  const domainGroups = [...domainGroupRectMap(task.geometry?.groups)].map(([id, { x, y, width, height }]) => ({ id, x, y, width, height }));
  return { placements: [...task.placements], domainGroups, canvas: boardRound(task.placements, domainGroups, task, 'tidyLandscape/all pinned') };
}

/** One group's members laid out, its box keeping its top-left corner and taking the size they need. */
export function layOutGroup(
  task: Pick<LandscapeTask, 'elements' | 'links' | 'options'>, id: string, members: readonly PlacedNode[], corner: { x: number; y: number },
): { placements: PlacedNode[]; rect: DomainGroupRect } {
  const laid = arrange({
    boxes: members.map((placement) => ({ id: placement.id, ...boxOf(task, placement), cluster: id })),
    clusters: [{ id, padding: GROUP_PAD }],
    links: task.links,
  }, task.options);
  const { width, height } = laid.clusters.get(id) ?? laid;
  return {
    // The membership is written too: a member by where it stands may carry another group's name, or none.
    placements: members.map((placement) => ({ ...at(placement, laid.boxes.get(placement.id), corner), group: id })),
    rect: { id, x: corner.x, y: corner.y, width, height },
  };
}

function at(placement: PlacedNode, spot: { x: number; y: number } | undefined, offset: { x: number; y: number }): PlacedNode {
  return spot ? { ...placement, x: spot.x + offset.x, y: spot.y + offset.y } : placement;
}

function anchorsOf(task: LandscapeTask): ArrangeAnchor[] {
  return [...task.bands].map(([id, zone]) => ({ id, edge: EDGE_OF[zone] }));
}

/**
 * What the landscape keeps from each band: a lane for half the lines between
 * them, since the rest run straight, and beside it, where those lines run
 * across, a little for their names.
 */
function insetsOf(task: LandscapeTask): Record<ResizableZone, number> {
  const inside = new Set(task.placements.map((placement) => placement.id));
  const inset: Record<ResizableZone, number> = { actors: 0, management: 0, inputChannels: 0, externalSystems: 0 };
  for (const zone of RESIZABLE_ZONES) {
    const links = task.links.filter(({ source, target }) =>
      (inside.has(source) && task.bands.get(target) === zone) || (inside.has(target) && task.bands.get(source) === zone));
    const names = BAND_AXIS[zone] === 'column' ? Math.min(INSET.name, Math.max(0, ...links.map((link) => link.label ?? 0))) : 0;
    inset[zone] = names + Math.min(INSET.most, Math.max(INSET.least, 24 + 14 * Math.ceil(links.length / 2)));
  }
  return inset;
}

/** The board for a landscape of this size, and where its corner goes: the middle of its zone. */
function boardFor(laid: Arrangement, task: LandscapeTask, path: string): { canvas: LandscapeResult['canvas']; offset: { x: number; y: number } } {
  const inset = insetsOf(task);
  const { canvas } = settleBoard((sizes) => ({
    width: Math.max(task.leastBoard.width, task.bandsNeed.width, laid.width + inset.inputChannels + inset.externalSystems + sizes.inputChannels + sizes.externalSystems),
    height: Math.max(task.leastBoard.height, task.bandsNeed.height + sizes.actors + sizes.management, laid.height + inset.actors + inset.management + sizes.actors + sizes.management),
  }), task.geometry, path);
  const zone = zoneRect('landscape', { ...(task.geometry ?? {}), canvas });
  const within = (from: number, room: number, length: number, before: number, after: number) =>
    Math.round(from + before + Math.max(0, (room - before - after - length) / 2));
  return {
    canvas,
    offset: {
      x: within(zone.x, zone.width, laid.width, inset.inputChannels, inset.externalSystems),
      y: within(zone.y, zone.height, laid.height, inset.actors, inset.management),
    },
  };
}

/** The board round a landscape that stands where it stands. */
function boardRound(placements: readonly PlacedNode[], groups: readonly DomainGroupRect[], task: LandscapeTask, path: string): LandscapeResult['canvas'] {
  const inset = insetsOf(task);
  const all = boundsOf([...groups, ...placements.map((placement) => ({ x: placement.x, y: placement.y, ...boxOf(task, placement) }))]);
  return settleBoard((sizes) => ({
    width: Math.max(task.leastBoard.width, task.bandsNeed.width, all ? all.x + all.width + sizes.externalSystems + inset.externalSystems : 0),
    height: Math.max(task.leastBoard.height, task.bandsNeed.height + sizes.actors + sizes.management, all ? all.y + all.height + sizes.management + inset.management : 0),
  }), task.geometry, path).canvas;
}
