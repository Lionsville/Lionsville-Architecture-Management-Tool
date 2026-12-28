// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The layers of one application in the board's place, asked for from the board, the schematic or the application's own rows. */
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { draftOf, type LayersDraft } from '../../model/categories';
import { placedNodes } from '../../model/placement';
import type { DesignDiagram, DesignElement, DesignModel } from '../../model/types';
import { lazyPart } from '../../widgets/lazyPart';
import type { EditorParts } from '../editorParts';
import type { LayersPage as LayersPageShape } from './LayersPage';

const LayersPage = lazyPart<ComponentProps<typeof LayersPageShape>>(() => import('./LayersPage').then((held) => held.LayersPage));

/**
 * The application a view is the inside of, where its layers may be changed here: its own
 * diagram's, or for a landscape read as a schematic the one it is about. One another scope
 * defines is that scope's to arrange.
 */
export function layersOwner(model: DesignModel, diagram: DesignDiagram): DesignElement | undefined {
  const inLandscape = (diagram.members ?? []).filter((member) => (member.zone ?? 'landscape') === 'landscape').map((member) => member.id);
  const candidates = diagram.kind === 'container' ? [diagram.applicationElementId]
    : inLandscape.filter((id) => model.elements.some((element) => element.id === id && element.kind === 'application' && !element.outside));
  if (candidates.length !== 1) return undefined;
  const owner = model.elements.find((element) => element.id === candidates[0]);
  return owner && owner.ref === undefined && model.elements.some((element) => element.kind === 'component' && element.parentId === owner.id) ? owner : undefined;
}

/** What the board is laid out by, for telling whether that changed while the layers were up. */
const saidBy = (draft: LayersDraft) => JSON.stringify([draft.layers, [...draft.said]]);

/**
 * The application whose layers are up in the board's place, and nothing where the board
 * is. However they are left — closed, or by reading the board another way — its own board
 * is laid out by what changed, once it is the model on the screen.
 */
export function useBoardLayers(parts: EditorParts, diagram: DesignDiagram): ComponentProps<typeof LayersPageShape> | undefined {
  const { state, dialogs, layout, readOnly } = parts;
  const { model } = state;
  const owner = readOnly ? undefined : model.elements.find((element) => element.id === dialogs.layersOf);
  const draft = useMemo(() => {
    const board = owner && model.diagrams.find((one) => one.kind === 'container' && one.applicationElementId === owner.id);
    return owner && draftOf(owner, model.elements, new Map(board ? placedNodes(board).map((placed) => [placed.id, placed]) : []));
  }, [owner, model.elements, model.diagrams]);
  const opened = useRef<{ said: string; now: string } | undefined>(undefined);
  const [laying, setLaying] = useState(false);
  const own = diagram.kind === 'container' && diagram.applicationElementId === dialogs.layersOf;
  useEffect(() => {
    if (draft) { const now = saidBy(draft); opened.current = { said: opened.current?.said ?? now, now }; return; }
    const was = opened.current;
    opened.current = undefined;
    if (was && was.said !== was.now) setLaying(true);
  }, [draft]);
  const mine = useRef(false);
  useEffect(() => { if (dialogs.layersOf !== undefined) mine.current = own; }, [dialogs.layersOf, own]);
  const { handleLayers } = layout;
  useEffect(() => {
    if (!laying) return;
    setLaying(false);
    if (mine.current) void handleLayers();
  }, [laying, handleLayers]);
  const { setLayersOf } = dialogs;
  // Another view, and they are not what was asked about any more.
  useEffect(() => () => setLayersOf(undefined), [diagram.id, setLayersOf]);
  if (!owner || !draft) return undefined;
  const names = new Map(model.elements.map((element) => [element.id, element.name]));
  return {
    name: owner.name, draft, nameOf: (id) => names.get(id) ?? id,
    onChange: (next) => state.actions.setLayers(owner.id, next),
    onClose: () => setLayersOf(undefined),
  };
}

export const BoardLayers = LayersPage;
