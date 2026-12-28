// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The lines a board draws, as the placement is given them: only what is drawn
 * may decide where a box goes. A row that hosts one element on another is on
 * the model and on no board, and an interface that has landed on a container is
 * drawn there and not at the boundary.
 */
import { hoistedEnd, landedInterfaces } from '../model/containerDiagram';
import { placedNodes } from '../model/placement';
import { isFlow } from '../model/relations';
import type { DesignDiagram, DesignModel, ElementId } from '../model/types';
import type { ArrangeLink } from './arrange';
import { edgeLabelSize } from './edgeLabelSize';

export function drawnLinks(model: DesignModel, diagram: DesignDiagram): ArrangeLink[] {
  const elements = new Map(model.elements.map((element) => [element.id, element]));
  const byId = (id: ElementId) => elements.get(id);
  const placed = new Set(placedNodes(diagram).map((placement) => placement.id).filter((id) => elements.has(id)));
  const landed = landedInterfaces(model.relations, byId, diagram, placed);
  return model.relations.flatMap((relation) => {
    if (!isFlow(relation) || landed.has(relation.id)) return [];
    const source = hoistedEnd(byId, diagram, relation.sourceId);
    const target = hoistedEnd(byId, diagram, relation.targetId);
    if (source === target || !placed.has(source) || !placed.has(target)) return [];
    const label = edgeLabelSize(relation)?.width;
    return [{
      id: relation.id, source, target,
      ...(relation.isBidirectional ? { twoWay: true } : {}),
      ...(label !== undefined ? { label } : {}),
    }];
  });
}
