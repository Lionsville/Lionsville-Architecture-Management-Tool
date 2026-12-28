// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The lines a board draws, for the placement and for the router: only what is drawn
 * may decide where a box goes, or push another line aside. A row that hosts one element on another is on
 * the model and on no board, and an interface that has landed on a container is
 * drawn there and not at the boundary.
 */
import { hoistedEnd, landedInterfaces } from '../model/containerDiagram';
import { placedNodes } from '../model/placement';
import { isFlow } from '../model/relations';
import type { DesignConnection, DesignDiagram, DesignModel, ElementId } from '../model/types';
import type { ArrangeLink } from './arrange';
import { edgeLabelSize } from './edgeLabelSize';

/** The rows this diagram draws as lines, each ending at the boxes it is drawn between (`hoistedEnd`). */
export function drawnRelations(model: DesignModel, diagram: DesignDiagram): DesignConnection[] {
  const elements = new Map(model.elements.map((element) => [element.id, element]));
  const byId = (id: ElementId) => elements.get(id);
  const placed = new Set(placedNodes(diagram).map((placement) => placement.id).filter((id) => elements.has(id)));
  const landed = landedInterfaces(model.relations, byId, diagram, placed);
  return model.relations.flatMap((relation) => {
    if (!isFlow(relation) || landed.has(relation.id)) return [];
    const sourceId = hoistedEnd(byId, diagram, relation.sourceId);
    const targetId = hoistedEnd(byId, diagram, relation.targetId);
    // A row from a box to itself is no line, and the router says so; two ends hoisted to one box are nothing at all here.
    if ((sourceId === targetId && relation.sourceId !== relation.targetId) || !placed.has(sourceId) || !placed.has(targetId)) return [];
    return [sourceId === relation.sourceId && targetId === relation.targetId ? relation : { ...relation, sourceId, targetId }];
  });
}

export function drawnLinks(model: DesignModel, diagram: DesignDiagram): ArrangeLink[] {
  return drawnRelations(model, diagram).filter((relation) => relation.sourceId !== relation.targetId).map((relation) => {
    const label = edgeLabelSize(relation)?.width;
    return {
      id: relation.id, source: relation.sourceId, target: relation.targetId,
      ...(relation.isBidirectional ? { twoWay: true } : {}),
      ...(label !== undefined ? { label } : {}),
    };
  });
}
