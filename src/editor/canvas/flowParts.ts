// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/* What a board hands the canvas beside its cards and lines: which lines take a tab, the group a right-click selects, and what its map draws. */
import type { Edge } from '../../flow';
import type { MapRegion } from '../../flow';
import { domainGroupRectMap } from '../../model/placement';
import type { DesignDiagram, Layer7Zone } from '../../model/types';
import { zoneRect } from '../../model/zones';
import type { Selection } from '../useEditorState';

/**
 * The lines that take a tab: only those of what is selected. The canvas draws the
 * lines ahead of the cards, so with every line in the tab order Tab walked them all
 * before the first card; a line is reached from its card instead. A line that says
 * for itself whether it takes the focus keeps its word.
 */
export function linesInTabOrder<E extends Pick<Edge, 'id' | 'source' | 'target' | 'focusable'>>(
  edges: readonly E[],
  elements: ReadonlySet<string>,
  lines: ReadonlySet<string>,
): E[] {
  return edges.map((edge) => {
    if (edge.focusable !== undefined) return edge;
    const reached = lines.has(edge.id) || elements.has(edge.source) || elements.has(edge.target);
    return reached ? { ...edge, focusable: true } : edge;
  });
}

/** One group selected, as a right-click on it selects it: the panel says what the menu acts on. */
export const selectGroup = (groupId: string): Selection => ({ elementIds: [], connectionIds: [], domainGroups: [groupId] });

/** The bands round the landscape, which is the middle and left bare. */
const EDGE_BANDS: readonly Layer7Zone[] = ['actors', 'inputChannels', 'externalSystems', 'management'];

/**
 * What the map of the board draws under the cards: a landscape's bands and its groups,
 * which are places on it rather than things, and the whole of what a reader finds a
 * card by from far off.
 */
export function mapRegions(diagram: DesignDiagram, colours: { band: string; node: string }): MapRegion[] {
  if (diagram.kind !== 'layer7') return [];
  const zones = EDGE_BANDS.map((zone) => ({ id: `zone:${zone}`, rect: zoneRect(zone, diagram.geometry), fill: colours.band, stroke: 'none' }));
  const names = new Map((diagram.groups ?? []).map((group) => [group.id, group.name]));
  const groups = [...domainGroupRectMap(diagram.geometry?.groups)].map(([id, rect]) => ({ id: `group:${id}`, name: names.get(id), rect, fill: 'none', stroke: colours.node }));
  return [...zones, ...groups];
}
