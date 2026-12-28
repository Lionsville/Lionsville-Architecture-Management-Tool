// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Going a depth in and out: by ⌘↓ and ⌘↑, and by the press a zoom suggests (ADR-0053). */
import { findContainerDiagram } from '../model/containerDiagram';
import { nodeFigure } from '../model/kinds';
import { placedNodes, placementRect } from '../model/placement';
import type { DesignDiagram, DesignModel, ElementId, Rect } from '../model/types';
import type { DepthsApi } from './canvas/DepthHint';
import { landingOn } from './canvas/depths';
import type { EditorParts } from './editorParts';
import { levelUpOf, viewWord } from './EditorToolbar';

/** Into what this element holds, where a view of it exists. */
function goInto(parts: Pick<EditorParts, 'state' | 'props'>, elementId: ElementId): void {
  const under = findContainerDiagram(parts.state.model, elementId);
  if (under) parts.props.document.onActiveDiagramChange(under.id);
}

/** ⌘↓: what the selected application or container holds. Enter stays with its documentation, ⇧Enter with the selection. */
export function levelIn(parts: EditorParts): void {
  const element = parts.state.selectedElement;
  if (element?.kind === 'application' || element?.kind === 'component') goInto(parts, element.id);
}

/** ⌘↑: the level above, or back where this diagram was opened from. */
export function levelOut(parts: EditorParts, diagram: DesignDiagram | undefined): void {
  if (diagram?.kind !== 'container') return;
  const up = levelUpOf(parts.state.model, diagram, parts.cameFrom);
  if (up) parts.props.document.onActiveDiagramChange(up.id);
}

/** Where the card an inner view is about is drawn on the view above it. */
export function cardOn(model: Pick<DesignModel, 'elements'>, above: DesignDiagram, elementId: ElementId | undefined): Rect | undefined {
  const placement = placedNodes(above).find((one) => one.id === elementId);
  const element = model.elements.find((one) => one.id === elementId);
  return placement && element ? placementRect(nodeFigure(element, placement.zone), placement) : undefined;
}

/** What the board may suggest: the view under a card, and the one above, back on the card this view is about. */
export function depthsOf(parts: EditorParts, diagram: DesignDiagram): DepthsApi {
  const up = diagram.kind === 'container' ? levelUpOf(parts.state.model, diagram, parts.cameFrom) : undefined;
  return {
    enter: (elementId) => {
      const under = findContainerDiagram(parts.state.model, elementId);
      if (!under) return;
      // Seen whole on the way in, wherever it was left before.
      parts.viewports.forget(under.id);
      goInto(parts, elementId);
    },
    ...(up ? {
      above: {
        name: viewWord(parts.state.model, up),
        leave: (pane) => {
          const card = cardOn(parts.state.model, up, diagram.applicationElementId);
          if (card) parts.viewports.keep(up.id, landingOn(card, pane));
          parts.props.document.onActiveDiagramChange(up.id);
        },
      },
    } : {}),
  };
}
