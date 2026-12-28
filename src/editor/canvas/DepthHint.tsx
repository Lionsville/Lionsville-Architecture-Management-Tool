// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { getNodesBounds, Panel, useFlowStore, type FlowState } from '../../flow';
import { useStrings } from '../../i18n/LanguageContext';
import type { ElementId } from '../../model/types';
import { Button } from '../../widgets/kit/Button';
import type { ElementNode } from '../nodes/nodeData';
import { containersWord } from '../nodes/BoardTile';
import { closeUpOn, farFrom } from './depths';

/** The views a board can offer the way to: under a card on it, and over the whole of it. */
export interface DepthsApi {
  enter(elementId: ElementId): void;
  /** Absent on a view with none above it. The pane's size, for the view above to stand on the card. */
  above?: { name: string; leave(pane: { width: number; height: number }): void };
}

/** The card with a view under it that is being looked at from close by. */
function lookedInto(state: FlowState): string | undefined {
  const [x, y, zoom] = state.transform;
  const cards = (state.nodes as ElementNode[])
    .filter((node) => node.data.hasContainerDiagram && node.type !== 'applicationBoundary')
    .map((node) => ({ id: node.id, rect: { x: node.position.x, y: node.position.y, width: node.width ?? 0, height: node.height ?? 0 } }));
  return cards.length > 0 ? closeUpOn(cards, { x, y, zoom }, state)?.id : undefined;
}

function lookedAwayFrom(state: FlowState): boolean {
  const [x, y, zoom] = state.transform;
  return state.nodes.length > 0 && farFrom(getNodesBounds(state.nodes), { x, y, zoom }, state);
}

/**
 * Suggests the next depth where a zoom is heading for it (ADR-0053): close on a card with
 * a view under it, that view; far out of an inner view, the one above. It only ever
 * suggests. A zoom changes how near one stands and never which view is open: that is a
 * press here, a double-click, the menu or ⌘↓ and ⌘↑.
 */
export function DepthHint({ to }: { to: DepthsApi | undefined }) {
  const { t } = useStrings();
  const into = useFlowStore((state) => (to ? lookedInto(state) : undefined));
  const away = useFlowStore((state) => (to?.above ? lookedAwayFrom(state) : false));
  const card = useFlowStore((state) => (into === undefined ? undefined : (state.nodes as ElementNode[]).find((node) => node.id === into)));
  const width = useFlowStore((state) => state.width);
  const height = useFlowStore((state) => state.height);
  if (!to) return null;
  const { above } = to;
  const offer = card
    ? {
      says: `${card.data.element.name} · ${containersWord(card.data.containerCount ?? 0, t, card.data.element.kind === 'component')}`,
      act: t(card.data.element.kind === 'component' ? 'menu.openComponents' : 'menu.openContainer'),
      go: () => to.enter(card.id),
    }
    : away && above ? { says: undefined, act: t('toolbar.backTo', { name: above.name }), go: () => above.leave({ width, height }) } : undefined;
  if (!offer) return null;
  return (
    <Panel position="top-center" data-canvas-float="">
      <div className="lv-crossing lv-depth" role="status" data-testid="depth-hint">
        {offer.says && <span>{offer.says}</span>}
        <Button size="small" onClick={offer.go} data-testid="depth-go">{offer.act}</Button>
      </div>
    </Panel>
  );
}
