// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { useNodes, ViewportPortal } from '../../flow';
import { categoryBands, LAYER_NAME_ROOM, placedBands, type CategoryBox } from '../../layout/categoryLayers';
import { placesLayers } from '../../model/categories';
import type { DesignElement } from '../../model/types';
import type { ElementNodeData } from '../nodes/nodeData';

/**
 * The layers behind the containers, measured off the live nodes as the deployment boxes
 * are: where the application put them, with their blocks, or else a row per category.
 * Only its own containers are in them: another application's, drawn here for the lines
 * to it, are in that one's layers and say nothing about these.
 */
export function CategoryBands({ owner }: { owner?: DesignElement }) {
  const nodes = useNodes();
  const boxes: CategoryBox[] = [];
  for (const node of nodes) {
    const { element } = node.data as ElementNodeData;
    if (element.kind !== 'component' || element.parentId !== owner?.id) continue;
    boxes.push({
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      width: node.measured?.width ?? node.width ?? 0,
      height: node.measured?.height ?? node.height ?? 0,
      ...(element.category ? { category: element.category } : {}),
    });
  }
  const bands = owner && placesLayers(owner) ? placedBands(owner, boxes) : categoryBands(boxes);
  if (bands.length === 0) return null;
  return (
    <ViewportPortal>
      {bands.map((band) => (
        <div
          key={`${band.placed ?? ''}${band.category}${band.rect.x}:${band.rect.y}`}
          className="lv-layer"
          data-testid={band.placed === 'block' ? 'category-block' : 'category-band'}
          data-placed={band.placed}
          style={{ left: band.rect.x, top: band.rect.y, width: band.rect.width, height: band.rect.height }}
        >
          <span className="lv-layer__name" style={band.placed ? undefined : { width: LAYER_NAME_ROOM - 28 }}>{band.category}</span>
        </div>
      ))}
    </ViewportPortal>
  );
}
