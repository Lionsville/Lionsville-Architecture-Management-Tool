// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { placedNodes } from '../model/placement';
import { useReactFlow } from '@xyflow/react';
import { useFitBoard } from './canvas/fitAll';
import { BOARD_ZOOM, stepZoomAlong } from '../widgets/kit/zoom';
import { GRID_SIZE } from './canvas/DiagramCanvas';
import { namedAsCopies, pasteOffsetFor, serializeSelection, type ClipboardPayload } from '../model/clipboard';
import { NODE_SIZES } from '../model/placement';
import type {
  DesignConnection,
  DesignDiagram,
  DesignElement,
  DesignModel,
  ElementId,
  Point,
} from '../model/types';
import { isEditableTarget, isShortcutIgnoredTarget, OWN_WALK_ATTR, ownsArrows, ownsContextMenu, ownsEnter, ownsWalk } from './isEditableTarget';
import { enterIsTheItems } from './canvas/keyboardIntent';
import { CANVAS_SHORTCUTS, detectPlatform, matchEvent } from './keymap';
import { claimKey, keyClaimed } from '../widgets/kit/keys';
import {
  EMPTY_SELECTION,
  isSelectionEmpty,
  selectAllContent,
  type EditorActions,
  type PlacementMove,
  type Selection,
} from './useEditorState';

/**
 * Everything the shortcut dispatch reads or drives. Mutating actions route
 * through the same batched `EditorActions` the pointer gestures use, so each
 * shortcut is one `commit` → one save round-trip. Undo/redo (U7, round-5
 * editor-features plan) re-emit the same cumulative batch off the in-memory
 * overlay-snapshot stack in `useEditorState`.
 */
export interface CanvasShortcutHandlers {
  readOnly: boolean;
  model: DesignModel;
  diagram?: DesignDiagram;
  selection: Selection;
  selectedElement?: DesignElement;
  selectedConnection?: DesignConnection;
  actions: EditorActions;
  /** In-memory undo/redo over content commits (U7). */
  undo(): void;
  redo(): void;
  setSelection(selection: Selection): void;
  /** Session clipboard (shared with U4a's copy/paste path). */
  clipboardRef: RefObject<ClipboardPayload | null>;
  /** Cmd+V cascade counter (shared with U4a); Mod+D must not touch it. */
  pasteCountRef: RefObject<number>;
  /** What a pasted or duplicated element is called where its name is taken already. */
  copyName?(name: string): string;
  onForceSave?(): void;
  onShowHelp(): void;
  /** Opens the delete-confirm dialog for a single selected element. */
  onRequestDeleteElement(elementId: ElementId): void;
  /**
   * Confirmation for the two deletes Delete used to do in silence: one
   * connection, and a whole multi-selection. Optional, and each falls back to
   * the action itself — an editor that wires no dialog keeps the old behaviour.
   */
  onRequestDeleteConnection?(connectionId: string): void;
  onRequestDeleteSelection?(selection: Selection): void;
  /** Shift+F10 / Menu key: the context menu for the current selection (or the canvas). */
  onOpenContextMenu(): void;
  /** F2: rename whatever is selected (inspector Name field, group label, edge label). */
  onRequestRename(): void;
  /** ⌘↓: into what the selected application holds. */
  onLevelIn?(): void;
  /** ⌘↑: back where a container diagram was opened from. */
  onLevelOut?(): void;
  /** ⌘F: the element finder. Absent = the chord is still swallowed, and inert. */
  onOpenSearch?(): void;
  /**
   * The host's menu bar carries ⌘Z and ⌘⇧Z and fires them itself (ADR-0005,
   * amended). On macOS a menu accelerator fires whether or not the page
   * handled the key, so if this hook acted too every press would undo twice;
   * with this set, the two chords pass through untouched and the host's
   * command is the one undo.
   */
  hostOwnsUndo?: boolean;
  /** Enter: the documentation page for the selected element. */
  onOpenDocumentation?(elementId: ElementId): void;
}

/** The two chords a control with a menu of its own keeps (`ownsContextMenu`). */
const CONTEXT_MENU = new Set(['context-menu', 'context-menu-key']);
/** The arrows, which a tablist, a menu or a radio group walks with (`ownsArrows`). */
const ARROWS = new Set(['nudge', 'nudge-fine']);

/**
 * Whether the focused control keeps this chord, although it takes the rest:
 * a tab keeps Shift+F10 for its own menu, and a tablist its arrows — without
 * this, ← → on the inspector's tabs moved the selected card as well.
 */
function keepsItsChord(id: string, target: EventTarget | null): boolean {
  if (CONTEXT_MENU.has(id)) return ownsContextMenu(target);
  // A page with a find of its own answers ⌘F wherever the focus is, even on nothing.
  if (id === 'find') return document.querySelector(`[${OWN_WALK_ATTR}]`) !== null;
  if ((ARROWS.has(id) || id === 'open-documentation') && ownsWalk(target)) return true;
  // Enter on the panel's tab or row presses it; it opened the record behind it before.
  if (id === 'open-documentation' && ownsEnter(target)) return true;
  return ARROWS.has(id) && ownsArrows(target);
}

/** Browser-owned chords we always suppress, even when the action is inert. */
const ALWAYS_PREVENT = new Set([
  'select-all',
  'duplicate',
  'force-save',
  'undo',
  'redo',
  'redo-alt',
  // The browser's find bar over a canvas of SVG finds nothing; ⌘F is ours.
  'find',
]);

/** The chords a host's menu bar may own instead of this hook. */
const HOST_MAY_OWN = new Set(['undo', 'redo', 'redo-alt']);

/**
 * Events the document listener has already dispatched, so the fallback listener
 * on the wrapper skips them.
 *
 * A `WeakSet` rather than `stopImmediatePropagation()`, which is what the
 * force-save listener used before 4B widened it to every chord. Stopping the
 * event outright would also take it away from React, whose own listeners sit on
 * the render root ABOVE the editor wrapper — and several of them are load-
 * bearing: Escape reverts the domain-group rename draft and closes the palette
 * tray on its way past. Marking the event keeps the "one keydown, one dispatch"
 * guarantee without silencing anybody else's handler.
 */
const handledEvents = new WeakSet<KeyboardEvent>();

const ARROW_DELTAS: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/**
 * The single owner of canvas keyboard shortcuts (DK4). It matches keys against
 * the declarative `CANVAS_SHORTCUTS`, suppresses the browser-owned combos, and
 * dispatches to `EditorActions` / React Flow view actions.
 *
 * **Where it listens.** On `document`, in the capture phase, for EVERY chord —
 * one listener per mounted editor, registered for the life of the mount. It
 * started (QF2) as a force-save-only escape hatch because the container
 * listener cannot fire when focus sits outside the wrapper; 4B widened it to
 * every chord for the mirror-image bug, a key pressed inside one of the
 * editor's PORTALLED dialogs and menus, which React renders at the end of
 * `document.body` where nothing bubbles to the wrapper at all.
 *
 * Listening that widely is only safe because the listener then decides
 * narrowly. It stays out of the way unless all of the following hold:
 *
 * - the wrapper is connected and VISIBLE — an editor nobody can see, a second
 *   one in a hidden tab panel, owns no keys;
 * - the target is INSIDE this editor's root, or nowhere in particular
 *   (`document.body`, where focus lands after a pane click). A chord typed
 *   into a search box elsewhere on the host page is not ours;
 * - the target is not EDITABLE (`isEditableTarget`) — typing keeps its keys.
 *   Escape is not this listener's at all: letting go of the selection is the
 *   last thing an Escape does, so it is heard on the window as it bubbles,
 *   after a field, a menu, the frame's panel and a page have had it, and from
 *   an inspector field with nothing of its own to put back too;
 * - the target does not own the keys itself (`isShortcutIgnoredTarget`: a
 *   `role="separator"` seam, anything marked `data-shortcuts-ignore`). Those
 *   keep every chord, Escape included.
 *
 * Force-save is the one documented exception to the middle two: ⌘S must flush
 * a pending save with the caret still in a field, and from a seam.
 *
 * **The second listener.** The returned callback ref attaches a keydown
 * listener to the editor container as well. Binding off the resolved element
 * (not a stable ref object) means it re-attaches whenever the container mounts
 * late or remounts — the wrapper only renders once `activeDiagramId` resolves,
 * so a plain `useEffect(..., [ref])` would miss it and every shortcut would
 * silently die. In a real editor it is a fallback: it earns its keep exactly
 * where the visibility gate above deliberately declines (a headless test, a
 * hidden panel). It applies the same editable and ignored-target guards, minus
 * force-save's licence — an editor nobody can see has no pending save worth
 * flushing from a field.
 *
 * **One keydown, one dispatch.** The document listener marks what it handled in
 * a module-level `WeakSet` and the container listener skips those events —
 * rather than `stopImmediatePropagation`, which would also take the key away
 * from React's own load-bearing handlers (see `handledEvents`).
 */
export function useCanvasShortcuts(
  handlers: CanvasShortcutHandlers,
): (node: HTMLElement | null) => void {
  const { getZoom, zoomTo, screenToFlowPosition } = useReactFlow();
  const fitView = useFitBoard();
  // Where the pointer last rested on the canvas, so a paste lands there; nothing once it has left.
  const pointerRef = useRef<{ x: number; y: number } | null>(null);

  // Latest closures reach the stable listener through refs, so the callback ref
  // stays stable and only re-binds when the DOM node itself changes.
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const pointerOnCanvas = () => (pointerRef.current ? screenToFlowPosition(pointerRef.current) : undefined);
  const viewRef = useRef<ViewActions>({ fitView, getZoom, zoomTo, pointerOnCanvas });
  viewRef.current = { fitView, getZoom, zoomTo, pointerOnCanvas };
  const platformRef = useRef(detectPlatform());
  const detachRef = useRef<(() => void) | null>(null);
  // The currently-attached wrapper node, read by the document force-save
  // listener to gate on "this editor is the active/visible surface".
  const nodeRef = useRef<HTMLElement | null>(null);

  /**
   * The document-level, capture-phase listener. Registered once per mount and
   * torn down on unmount; it no-ops unless this editor's wrapper is connected and
   * visible, so a background or hidden editor never hijacks the page's keys.
   *
   * It started as QF2's force-save-only escape hatch: the container listener
   * cannot fire when focus sits OUTSIDE the wrapper (on `document.body` after a
   * pane click), so ⌘S leaked to the browser's save-page dialog.
   *
   * **4B widens it to every chord, for the mirror-image bug.** Focus INSIDE the
   * editor but outside the canvas — an inspector button, a toolbar icon, the
   * panel seam — does reach the wrapper by bubbling, so the container listener
   * fires... except that React renders the editor's dialogs and menus into
   * portals at the end of `document.body`, and a chord pressed with focus in one
   * of those never reaches the wrapper at all. ⌘Z from an inspector button was
   * the reported symptom (review follow-up), and the fix has to be a listener
   * that sees the key wherever it was pressed and then decides.
   *
   * The decision is the important half, and it is deliberately narrow:
   * - the wrapper must be connected and visible (an editor nobody can see owns
   *   no keys);
   * - the event's target must be inside this editor's root, OR nowhere in
   *   particular (`document.body`, which is where focus lands after a pane
   *   click) — a chord typed into a search box somewhere else on the page is
   *   not ours, with the one documented exception of force-save;
   * - editable targets bail exactly as before, so typing keeps its keys.
   *
   * Force-save keeps its extra licence: it fires from an editable target too,
   * because flushing a pending save must work while the caret sits in a field.
   */
  useEffect(() => {
    /**
     * Escape lets go of the selection last of all (`widgets/kit/keys.ts`): on
     * the window as it bubbles, so a field reverting, a menu, the frame's panel
     * and a page closing have all had it first, and one that acted claimed it.
     * Ours from inside the editor, an inspector field with nothing to put back
     * included, or from around it while the editor is what is seen.
     */
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || keyClaimed(event)) return;
      const node = nodeRef.current;
      const h = handlersRef.current;
      if (!node || !node.isConnected || !h.diagram) return;
      const target = event.target;
      const inside = target instanceof Node && node.contains(target);
      const visible = node.offsetParent !== null || node.getClientRects().length > 0;
      // From outside the editor — the body, or the frame's chrome around it, where
      // the focus stays after the panel shut — while the board is what is up: not
      // from a field or a dialog of somebody else's, and not while a page is up
      // over the board, which hears it on the window too.
      const around = visible && !isEditableTarget(target) && document.querySelector('[data-place-page]') === null
        && !(target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]'));
      if (!inside && !around) return;
      if (isShortcutIgnoredTarget(target) || keepsItsChord('deselect', target)) return;
      // The first Escape in a box written in — a comment in the panel — leaves the box and keeps
      // what is in it; the next lets go of the selection, which asks about it (`usePanelDrafts`).
      if (leavesWritingFirst(event, target)) return;
      const def = CANVAS_SHORTCUTS.find((one) => one.id === 'deselect');
      if (!def || !matchEvent(event, def, platformRef.current)) return;
      if (def.when && !def.when({ readOnly: h.readOnly, hasSelection: !isSelectionEmpty(h.selection) })) return;
      claimKey(event);
      dispatch('deselect', event, h, viewRef.current, h.diagram);
    };
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      const node = nodeRef.current;
      // offsetParent alone misses a visible position:fixed wrapper (it reports
      // null there), so a non-empty client rect also counts as visible.
      const visible =
        node != null &&
        node.isConnected &&
        (node.offsetParent !== null || node.getClientRects().length > 0);
      if (!visible || !node) return;

      const h = handlersRef.current;
      if (!h.diagram) return;
      const target = event.target as globalThis.Node | null;
      // `document.body` (post-pane-click focus) counts as "ours"; so does
      // anything inside the wrapper. Everything else on the page does not.
      const inEditor =
        target == null || target === document.body || target === document || node.contains(target);
      const editable = isEditableTarget(event.target);
      const ignored = isShortcutIgnoredTarget(event.target);
      const ctx = { readOnly: h.readOnly, hasSelection: !isSelectionEmpty(h.selection) };

      for (const def of CANVAS_SHORTCUTS) {
        if (!matchEvent(event, def, platformRef.current)) continue;
        // Escape is the outermost thing a key does: heard on the window below.
        if (def.id === 'deselect') return;
        const forceSave = def.id === 'force-save';
        if (!inEditor && !forceSave) return;
        // A control that declared the keys its own gets ALL of them, Escape
        // included — that is what makes "Escape clears the palette filter
        // instead of deselecting" true rather than merely intended.
        if (ignored && !forceSave) return;
        // Bail inside text inputs so native typing keeps its keys — except for
        // force-save.
        if (editable && !forceSave) return;
        if (h.hostOwnsUndo && HOST_MAY_OWN.has(def.id)) return;
        if (keepsItsChord(def.id, event.target)) return;
        if (ALWAYS_PREVENT.has(def.id)) event.preventDefault();
        if (def.when && !def.when(ctx)) return;
        event.preventDefault();
        // One keydown, one dispatch: the fallback listener skips what this set
        // marks (see `handledEvents` for why it is not stopPropagation).
        handledEvents.add(event);
        dispatch(def.id, event, h, viewRef.current, h.diagram);
        return;
      }
    };
    document.addEventListener('keydown', onDocumentKeyDown, true);
    window.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('keydown', onDocumentKeyDown, true);
      window.removeEventListener('keydown', onEscape);
    };
  }, []);

  return useCallback((node: HTMLElement | null) => {
    // Detach from the previous node first, so a remount never leaves a listener
    // clinging to an orphaned, detached element.
    detachRef.current?.();
    detachRef.current = null;
    nodeRef.current = node;
    if (!node) return;

    // The fallback listener. In a real editor the document listener above has
    // already handled (and stopped) the event; this one earns its keep when the
    // wrapper reports itself invisible — an editor inside a hidden tab panel, a
    // headless test — where the visibility gate above deliberately declines.
    const onKeyDown = (event: KeyboardEvent) => {
      if (handledEvents.has(event)) return;
      const h = handlersRef.current;
      if (!h.diagram) return;
      const editable = isEditableTarget(event.target);
      // Same "not ours" verdict as the document listener — a seam or a
      // `data-shortcuts-ignore` control keeps its keys on both paths, or the
      // fallback would quietly reintroduce the double-dispatch.
      if (isShortcutIgnoredTarget(event.target)) return;
      const ctx = { readOnly: h.readOnly, hasSelection: !isSelectionEmpty(h.selection) };

      for (const def of CANVAS_SHORTCUTS) {
        if (!matchEvent(event, def, platformRef.current)) continue;
        // Escape is the window's listener's, after everything further in.
        if (def.id === 'deselect') return;
        // Bail inside text inputs so native typing keeps its keys.
        if (editable) return;
        if (h.hostOwnsUndo && HOST_MAY_OWN.has(def.id)) return;
        if (keepsItsChord(def.id, event.target)) return;
        if (ALWAYS_PREVENT.has(def.id)) event.preventDefault();
        if (def.when && !def.when(ctx)) return;
        event.preventDefault();
        dispatch(def.id, event, h, viewRef.current, h.diagram);
        return;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const onCanvas = (event.target as Element | null)?.closest?.('.react-flow') != null;
      pointerRef.current = onCanvas ? { x: event.clientX, y: event.clientY } : null;
    };
    const onPointerLeave = () => { pointerRef.current = null; };
    node.addEventListener('keydown', onKeyDown);
    node.addEventListener('pointermove', onPointerMove);
    node.addEventListener('pointerleave', onPointerLeave);
    detachRef.current = () => {
      node.removeEventListener('keydown', onKeyDown);
      node.removeEventListener('pointermove', onPointerMove);
      node.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);
}

type ViewActions = Pick<
  ReturnType<typeof useReactFlow>,
  'getZoom' | 'zoomTo'
> & { fitView: () => void; pointerOnCanvas: () => { x: number; y: number } | undefined };

/**
 * Where ⌘V puts what was copied: its top left at the pointer, where the pointer is
 * on the canvas, and a little further on each press after; with the pointer away,
 * a card's width to the side, so the copy never lies over the name it copies.
 */
function pasteOffset(payload: ClipboardPayload, step: number, view: ViewActions) {
  const at = view.pointerOnCanvas();
  if (at) return pasteOffsetFor(payload, { x: at.x + GRID_SIZE * (step - 1), y: at.y + GRID_SIZE * (step - 1) });
  return { x: (NODE_SIZES.application.width + GRID_SIZE) * step, y: 0 };
}

const asCopies = (h: CanvasShortcutHandlers, payload: ClipboardPayload) => (h.copyName ? namedAsCopies(payload, h.model, h.copyName) : payload);

/** A box written in, as a comment's: Escape there leaves it for the region it is in, and goes no further. */
function leavesWritingFirst(event: KeyboardEvent, target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || !target.matches('textarea, [contenteditable="true"], [contenteditable=""]')) return false;
  claimKey(event);
  const region = target.parentElement?.closest<HTMLElement>('[role="region"][tabindex]');
  if (region) region.focus({ preventScroll: true });
  else target.blur();
  return true;
}

function dispatch(
  id: string,
  event: KeyboardEvent,
  h: CanvasShortcutHandlers,
  view: ViewActions,
  diagram: DesignDiagram,
): void {
  switch (id) {
    case 'select-all':
      h.setSelection(selectAllContent(h.model, diagram));
      return;
    case 'deselect':
      h.setSelection(EMPTY_SELECTION);
      return;
    case 'delete':
      // Each of the three goes through the editor's dialogs: a single element to
      // the remove-or-delete question, a connection and a multi-selection to the
      // confirmation (which lets a group-box-only selection straight through —
      // removing a box is a layout edit, its elements survive). Cut is
      // deliberately NOT confirmed: the content is on the clipboard.
      if (h.selectedElement) h.onRequestDeleteElement(h.selectedElement.id);
      else if (h.selectedConnection) {
        if (h.onRequestDeleteConnection) h.onRequestDeleteConnection(h.selectedConnection.id);
        else h.actions.deleteConnection(h.selectedConnection.id);
      } else if (h.onRequestDeleteSelection) h.onRequestDeleteSelection(h.selection);
      else h.actions.deleteSelection(h.selection);
      return;
    case 'copy':
      copyToClipboard(h, diagram);
      return;
    case 'paste':
      if (h.clipboardRef.current) {
        const step = h.pasteCountRef.current + 1;
        h.actions.pasteClipboard(asCopies(h, h.clipboardRef.current), pasteOffset(h.clipboardRef.current, step, view));
        h.pasteCountRef.current = step;
      }
      return;
    case 'cut':
      copyToClipboard(h, diagram);
      h.actions.deleteSelection(h.selection);
      return;
    case 'duplicate': {
      // Serialize the CURRENT selection and paste at a fixed +grid offset,
      // independent of the Cmd+V cascade counter (never read/mutated here).
      const payload = serializeSelection(h.model, diagram, h.selection.elementIds);
      if (payload) h.actions.pasteClipboard(asCopies(h, payload), { x: NODE_SIZES.application.width + GRID_SIZE, y: 0 });
      return;
    }
    case 'nudge':
    case 'nudge-fine': {
      const delta = ARROW_DELTAS[event.key];
      if (!delta) return;
      const step = id === 'nudge-fine' ? 1 : GRID_SIZE;
      const moves = nudgeMoves(diagram, h.selection, delta.x * step, delta.y * step);
      if (moves.length > 0) h.actions.movePlacements(moves);
      return;
    }
    case 'zoom-in':
      void view.zoomTo(stepZoomAlong(view.getZoom(), 'in', BOARD_ZOOM));
      return;
    case 'zoom-out':
      void view.zoomTo(stepZoomAlong(view.getZoom(), 'out', BOARD_ZOOM));
      return;
    case 'fit-view':
      view.fitView();
      return;
    case 'zoom-100':
      void view.zoomTo(1, { duration: 300 });
      return;
    case 'force-save':
      h.onForceSave?.();
      return;
    case 'undo':
      h.undo();
      return;
    case 'redo':
    case 'redo-alt':
      h.redo();
      return;
    case 'help':
      h.onShowHelp();
      return;
    case 'context-menu':
    case 'context-menu-key':
      h.onOpenContextMenu();
      return;
    case 'open-documentation':
      openDocumentation(event, h);
      return;
    case 'rename':
      h.onRequestRename();
      return;
    default:
      goSomewhere(id, h);
  }
}

/** The keys that leave the canvas for somewhere else. */
function goSomewhere(id: string, h: CanvasShortcutHandlers): void {
  if (id === 'find') h.onOpenSearch?.();
  else if (id === 'level-in') h.onLevelIn?.();
  else if (id === 'level-out') h.onLevelOut?.();
}

/**
 * Enter opens the selected element's page — unless the key was pressed on a
 * card or a line the keyboard is choosing, where it selects that instead
 * (`keyboardIntent`). Without this, Tab to a second card and Enter opened the
 * first one's page and selected the second.
 */
function openDocumentation(event: KeyboardEvent, h: CanvasShortcutHandlers): void {
  if (!h.selectedElement || enterIsTheItems(event.target, h.selectedElement.id)) return;
  h.onOpenDocumentation?.(h.selectedElement.id);
}

function copyToClipboard(h: CanvasShortcutHandlers, diagram: DesignDiagram): void {
  const payload = serializeSelection(h.model, diagram, h.selection.elementIds);
  if (!payload) return;
  h.clipboardRef.current = payload;
  h.pasteCountRef.current = 0;
}

function nudgeMoves(
  diagram: DesignDiagram,
  selection: Selection,
  dx: number,
  dy: number,
): PlacementMove[] {
  const placementsById = new Map(placedNodes(diagram).map((p) => [p.id, p]));
  const moves: PlacementMove[] = [];
  for (const elementId of selection.elementIds) {
    const placement = placementsById.get(elementId);
    if (!placement) continue;
    // Preserve zone/group: a keyboard nudge shifts position without
    // re-resolving the layer7 band (that geometry lives in the canvas).
    moves.push({
      id: elementId,
      x: placement.x + dx,
      y: placement.y + dy,
      zone: placement.zone,
      group: placement.group,
    });
  }
  return moves;
}
