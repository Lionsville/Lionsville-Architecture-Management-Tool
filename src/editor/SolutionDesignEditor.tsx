// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { useCallback, useRef, useState, type JSX, type RefObject } from 'react';
import { FlowProvider } from '../flow';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import type { DesignDiagram, UploadedLogo } from '../model/types';
import type { ClipboardPayload } from '../model/clipboard';
import type { CommandMeta } from '../model/commands';
import type { SolutionDesignEditorProps } from './props';
import { LogoLibraryProvider } from './nodes/logoRegistry';
import { LanguageProvider, useStrings } from '../i18n/LanguageContext';
import { ViewportMemory } from './canvas/viewportMemory';
import { EMPTY_SELECTION, useEditorState } from './useEditorState';
import { useCanvasShortcuts } from './use-canvas-shortcuts';
import { usePanelDrafts } from './usePanelDrafts';
import { labelsOn, useViewSettings } from './useViewSettings';
import { useBoardView } from './useBoardView';
import { isLookingAway, useBoardDoors, useCarriedDay, useSelectionPerLevel, useShownDays } from './useShownDays';
import { useCanvasRequests, useDocumentation } from './useEditorRequests';
import { useDeleteRequests } from './useDeleteRequests';
import { useLayoutActions } from './useLayoutActions';
import { useBoardCapture, useExportDialog, usePictureUnpicked } from './useExport';
import { useDoubleClicks, useEditorHandle } from './useEditorHandle';
import { DeleteDialogs, EditorDialogs, EditorLateDialogs, useEditorDialogs } from './EditorDialogs';
import { InsideChoice } from './InsideChoice';
import { BoardLayers, useBoardLayers } from './layers/BoardLayers';
import { EditorDocumentationPage } from './EditorDocumentationPage';
import { BoardToolbar, newViewProps } from './EditorBoardToolbar';
import { AddPicker, useAddRequests } from './AddPicker';
import { BoardCanvas, LaidOutView, PaletteDock } from './EditorPanels';
import { InspectorDock } from './EditorInspectorDock';
import { ArrangeSeatProvider } from './inspector/arrangeSeat';
import type { ArrangeActs } from './inspector/arrangeSeat';
import type { EditorParts } from './editorParts';
import { BoardSchematic } from './EditorSchematic';
import { levelIn, levelOut } from './levels';
import { NewViewMenu } from './EditorToolbar';
import { usePlaceHost } from '../widgets/kit/placeHost';
import { createPortal } from 'react-dom';
import { PageState } from '../widgets/kit/PageState';
import { useHistoryKeys } from './useHistoryKeys';

/**
 * The @lionsville/solution-design editor: toolbar (diagram tabs/breadcrumb,
 * tidy, export), canvas (Layer 7 zones or C4 container view), and inspector.
 * Pure component over the host-owned model — see README.md for the host
 * contract (debounced saves, tempId reconciliation, merge strategy).
 *
 * The host must render it inside a sized container (it fills 100%/100%).
 */
export function SolutionDesignEditor(props: SolutionDesignEditorProps): JSX.Element {
  return (
    <FlowProvider>
      {/* The UI language, like the logo library below it, reaches every label
          through context rather than through a prop on every component. The
          default is English (see `LanguageContext`), so a host that passes no
          `language` keeps the editor it had. */}
      <LanguageProvider language={props.language?.value ?? 'en'}>
        {/* The uploaded logo library reaches nodes through context rather than
            through every node's props: a mark is decoration on an element that
            otherwise knows nothing about where marks come from. */}
        <LogoLibraryProvider value={props.logos?.library ?? EMPTY_LOGO_LIBRARY}>
          <EditorBody {...props} />
        </LogoLibraryProvider>
      </LanguageProvider>
    </FlowProvider>
  );
}

/**
 * Where a view would be, in a scope that has none: what the scope still is,
 * and one first step — the host's own question of which kind, where it asks
 * one, and a landscape otherwise. Read-only offers no step. ⌘Z works here as
 * on a board, so the removal that left it empty is one key away.
 */
function NoView({ props, readOnly }: { props: SolutionDesignEditorProps; readOnly: boolean }) {
  const { t } = useStrings();
  const { onNewView, onCreateLayer7 } = props.diagrams;
  const keys = useHistoryKeys(props.editing.history, readOnly);
  // Row two keeps its +, which sat after the tabs that went: making a view is still a press where it always was.
  const row = usePlaceHost()?.views ?? null;
  return (
    <Box ref={keys} data-testid="no-view" sx={{ p: 3, height: '100%' }}>
      {row && !readOnly && createPortal(<NewViewMenu props={newViewProps(props.diagrams)} />, row)}
      <PageState
        state="empty"
        title={t('board.noViewTitle')}
        body={t('board.noViewBody')}
        {...(readOnly ? {} : {
          action: { label: t('board.noViewAdd'), onPress: () => (onNewView ? onNewView(onCreateLayer7) : onCreateLayer7()) },
        })}
      />
    </Box>
  );
}

/** A board in detail, or read as a schematic, or the layers they are both drawn by (ADR-0053). */
function BoardBody({ parts, diagram }: { parts: EditorParts; diagram: DesignDiagram }) {
  const layers = useBoardLayers(parts, diagram);
  if (layers) return <BoardLayers {...layers} />;
  return parts.board.schematic ? <BoardSchematic parts={parts} diagram={diagram} /> : <BoardCanvas parts={parts} diagram={diagram} />;
}

/** Stable empty default — a fresh `[]` per render would re-run every consumer. */
const EMPTY_LOGO_LIBRARY: UploadedLogo[] = [];

/**
 * The editor's body: its state is the hooks beside it (`useEditorParts`), and
 * what it draws is the toolbar, the three docked panels and the dialogs, each
 * a component of its own over those parts.
 */
function EditorBody(props: SolutionDesignEditorProps) {
  const { t } = useStrings();
  const { parts, activeDiagram, setWrapperNode } = useEditorParts(props);
  const [pageBar, setPageBar] = useState<HTMLElement | null>(null);
  const arrangeSeat = useRef<ArrangeActs | null>(null);
  const { state, readOnly } = parts;
  // A page that keeps its width until something is picked says when the inspector is up; every other view leaves it so.
  const [dockShown, setDockShown] = useState(true);
  const documentationPage = (
    <EditorDocumentationPage
      props={props}
      state={state}
      readOnly={readOnly}
      docs={parts.docs}
      onRequestDelete={parts.deletes.setDeleteTarget}
    />
  );
  if (!activeDiagram) {
    // A scope that draws nothing, opened for an element's page: the page is
    // the whole of it. Without one, a scope with no views at all — its last
    // one removed, or never made — is an empty place that offers a view; a
    // view that is merely missing is said in words a reader can use rather
    // than as the host's mistake.
    return (
      <>
        {!parts.docs.element && (state.model.diagrams.length === 0
          ? <NoView props={props} readOnly={readOnly} />
          : (
            <Box sx={{ p: 3 }}>
              <Typography color="text.secondary">{t('error.diagramNotFound')}</Typography>
            </Box>
          ))}
        {documentationPage}
        <DeleteDialogs state={state} deletes={parts.deletes} roles={props.ownership?.roles} unitDeletion={props.ownership?.unitDeletion} onDeleted={parts.docs.close} />
      </>
    );
  }
  // A board is the canvas. A laid-out view is the host's page in its place
  // (ADR-0016). A drawing is neither: the host shows its picture, and the
  // board's tools stay put away. What stays docked beside the page is
  // `docksOf`'s to say.
  const body = viewBody(activeDiagram.kind);
  const docks = docksOf(activeDiagram.kind);
  const shown = parts.board.shownDiagram ?? activeDiagram;
  return (
    <ArrangeSeatProvider value={arrangeSeat}>
    <Box
      ref={setWrapperNode}
      sx={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}
    >
      <BoardToolbar parts={parts} diagram={activeDiagram} laidOut={body !== 'board'} onPageBar={setPageBar} />
      {/* A look is a state of the window: nothing else about the board may read as the live one (decision 4). */}
      <Box data-look-edge={parts.looking ? '' : undefined} data-testid="look-edge" sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {!readOnly && docks.palette && !parts.board.schematic && !parts.dialogs.layersOf && <PaletteDock parts={parts} diagram={activeDiagram} />}
        {body === 'board' ? <BoardBody parts={parts} diagram={shown} /> : <LaidOutView parts={parts} diagram={shown} pageBar={pageBar} onDock={setDockShown} />}
        {docks.inspector && dockShown && <InspectorDock parts={parts} diagram={activeDiagram} />}
      </Box>
      <EditorDialogs titleFrom={props.exportTitleBlock?.client} onSettingsChange={parts.readOnly ? undefined : props.diagrams.onSettingsChange} state={state} diagram={activeDiagram} deletes={parts.deletes} exports={parts.exports} dialogs={parts.dialogs} roles={props.ownership?.roles}
        unitDeletion={props.ownership?.unitDeletion} onDeleted={parts.docs.close} />
      <InsideChoice offers={parts.clicks.offers} onClose={parts.clicks.dismissOffers} />
      <AddPicker parts={parts} diagram={activeDiagram} />
      {documentationPage}
      <EditorLateDialogs props={props} state={state} dialogs={parts.dialogs} onFocus={parts.requests.requestFocus} />
    </Box>
    </ArrangeSeatProvider>
  );
}

/**
 * Every piece of the body's state, one hook per concern, composed in the
 * order they read each other: the view settings and the session first, the
 * layout passes — which say where a reader is shown the cards of a board
 * nobody has laid out — and the board's look over what they show, the
 * requests and the deletes over the selection, the export over those, and
 * the doors a host and the keyboard come in by last.
 */
function useEditorParts(given: SolutionDesignEditorProps) {
  // What the board opens goes through its own doors, so a day carried is one asked from it.
  const { props, from: wentFrom } = useBoardDoors(given);
  const theme = useTheme();
  const { t, language } = useStrings();
  const state = useEditorState(props);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const activeDiagram = state.model.diagrams.find((d) => d.id === props.document.activeDiagramId);
  // The host's look when it holds one, so its scrubber and this bar move one
  // thing; the editor's own otherwise.
  const modelRef = useRef(state.model);
  modelRef.current = state.model;
  const ownDays = useShownDays(useCallback((id: string) => modelRef.current.diagrams.find((d) => d.id === id)?.asOf, []));
  const viewing = props.document.viewing ?? ownDays;
  const looking = isLookingAway(activeDiagram, viewing.days);
  const cameFrom = useCarriedDay(activeDiagram, viewing, wentFrom);
  useSelectionPerLevel(activeDiagram?.id, cameFrom, state.selection, state.setSelection, activeDiagram?.kind === 'container' ? EMPTY_SELECTION : undefined);
  const writable = !(props.editing.readOnly ?? false);
  // A look is read-only (ADR-0027, amended): everything that draws from `readOnly`
  // puts its edits away, and what takes the day it is looking at reads `writable`.
  const readOnly = !writable || looking;
  const view = useViewSettings(props.preferences);
  const session = useEditorSession();
  const layout = useLayoutActions({
    props, state, diagram: activeDiagram, readOnly,
    tidyOptions: view.tidyOptions, groupTidyOptions: view.groupTidyOptions, t, viewports: session.viewports,
  });
  const board = useBoardView({
    model: state.model, diagram: layout.shown, viewing,
    platformTree: props.ownership?.platformTree, theme, actions: state.actions,
  });
  const requests = useCanvasRequests(props, state, view.setInspectorCollapsed);
  const docs = useDocumentation(props, state, activeDiagram);
  const deletes = useDeleteRequests(state, activeDiagram, readOnly, props.ownership?.roles?.today, props.ownership?.unitDeletion);
  const exports = useExportDialog({
    props, wrapperRef, theme, showEdgeLabels: activeDiagram ? labelsOn(view, activeDiagram) : view.showEdgeLabels, reportLayoutError: layout.reportLayoutError,
    titleBlock: {
      // The board as drawn, whose sheet the picture frames: for a reader, one
      // nobody has laid out carries the pass's canvas. Its own fields are the
      // stored board's, so the title block reads the same.
      diagram: layout.shown, model: state.model, lookingAt: board.lookingAt, host: props.exportTitleBlock,
      showLifecycle: view.showLifecycle, showStatus: view.containerStatus, t, language,
    },
  });
  usePictureUnpicked(exports.exportOptions !== undefined, state.selection, state.setSelection, EMPTY_SELECTION);
  const capture = useBoardCapture(wrapperRef, activeDiagram, theme, props.logos?.onExportImagesMissing);
  const dialogs = useEditorDialogs(props.onShowShortcuts);
  const adding = useAddRequests();
  const clicks = useDoubleClicks(props, state, activeDiagram, docs.open);
  const panel = usePanelDrafts(state);
  const parts: EditorParts = {
    props, state, panel, readOnly, writable, looking, cameFrom, view, board, layout, requests, docs, deletes, exports, dialogs, clicks, adding,
    capturing: capture.capturing, ...session,
  };
  useEditorHandle({
    onHandle: props.onHandle, state, diagram: activeDiagram, readOnly,
    // A reader's pass is waited out like the writer's, and what it drew is
    // what a host's crop is worked out over.
    busy: layout.busy !== undefined || layout.reading,
    ...(layout.shown && layout.shown !== activeDiagram ? { drawn: layout.shown } : {}),
    tidy: useCallback((meta?: CommandMeta) => layout.handleTidy(undefined, true, meta), [layout.handleTidy]),
    routeEdges: layout.handleRouteEdges, capture: capture.captureBoard, deletes, showShortcuts: dialogs.openHelp, exportPicture: exports.openExport,
  });
  const setWrapperNode = useKeyboard(parts, activeDiagram, wrapperRef);
  return { parts, activeDiagram, setWrapperNode };
}

/** Session state no hook owns: where each board was left, and the clipboard. */
function useEditorSession() {
  const viewports = useRef(new ViewportMemory());
  const clipboardRef = useRef<ClipboardPayload | null>(null);
  const pasteCountRef = useRef(0);
  return { viewports: viewports.current, clipboardRef, pasteCountRef };
}

/**
 * ONE owner of canvas keys (DK4): the declarative keymap-driven hook. It bails
 * inside text inputs, drives copy/paste/cut/duplicate/nudge/select-all through
 * the same batched actions, and calls the view actions from useFlow().
 * Delete still routes through the confirm dialog, and the canvas's own Delete
 * stays off (deleteKeyCode={null} on DiagramCanvas).
 *
 * The wrapper ref (used by the PNG export) and the shortcut hook's callback
 * ref are attached to the same node, so the listener (re)binds whenever the
 * wrapper mounts — it only renders once the active diagram resolves.
 */
function useKeyboard(
  parts: EditorParts,
  activeDiagram: DesignDiagram | undefined,
  wrapperRef: RefObject<HTMLDivElement | null>,
) {
  const { props, state, requests, deletes, dialogs } = parts;
  const { t } = useStrings();
  const setShortcutContainer = useCanvasShortcuts({
    readOnly: parts.readOnly,
    model: state.model,
    diagram: activeDiagram,
    selection: state.selection,
    selectedElement: state.selectedElement,
    selectedConnection: state.selectedConnection,
    actions: state.actions,
    undo: state.undo,
    redo: state.redo,
    // Escape and select-all are the person's: the panel's draft is asked about first.
    setSelection: parts.panel.choose,
    clipboardRef: parts.clipboardRef,
    pasteCountRef: parts.pasteCountRef,
    copyName: (name) => t('menu.copyName', { name }),
    onForceSave: props.onForceSave,
    onShowHelp: dialogs.openHelp,
    onRequestDeleteElement: deletes.setDeleteTarget,
    onRequestDeleteConnection: deletes.requestDeleteConnection,
    onRequestDeleteSelection: deletes.requestDeleteSelection,
    onOpenContextMenu: () => requests.requestMenu('open'),
    onRequestRename: () => requests.requestMenu('rename'),
    onLevelIn: () => levelIn(parts),
    onLevelOut: () => levelOut(parts, activeDiagram),
    onOpenSearch: dialogs.openSearch,
    onOpenDocumentation: parts.docs.open,
    hostOwnsUndo: props.editing.history.keysOwnedByHost,
  });
  return useCallback((node: HTMLDivElement | null) => {
    wrapperRef.current = node;
    setShortcutContainer(node);
  }, [setShortcutContainer, wrapperRef]);
}

/**
 * What the body under the toolbar is. A drawing is not a board and not laid
 * out: the host draws its picture in the slot a laid-out view uses, and the
 * canvas is not opened under it.
 */
function viewBody(kind: DesignDiagram['kind']): 'board' | 'laidOut' | 'drawing' {
  switch (kind) {
    case 'layer7':
    case 'container':
      return 'board'
    case 'sheet':
    case 'map':
    case 'technology':
    case 'chart':
    case 'conway':
      return 'laidOut'
    case 'drawing':
      return 'drawing'
    default: {
      const unexpected: never = kind
      return unexpected
    }
  }
}

/**
 * What stays docked beside a view. A board keeps the palette and the
 * inspector. The technology landscape has one reader of its own, and takes the
 * inspector into that column for a record (`PageView.record`). The organisation
 * chart keeps the inspector — a unit or an application chosen on it is edited
 * there, its people assigned and its interactions declared — and no palette,
 * because nothing is placed on it. A sheet, a map and a Conway map have their
 * own panel, and a drawing is a picture.
 */
function docksOf(kind: DesignDiagram['kind']): { palette: boolean; inspector: boolean } {
  switch (kind) {
    case 'layer7':
    case 'container':
      return { palette: true, inspector: true }
    case 'chart':
      return { palette: false, inspector: true }
    case 'sheet':
    case 'map':
    case 'conway':
    case 'technology':
    case 'drawing':
      return { palette: false, inspector: false }
    default: {
      const unexpected: never = kind
      return unexpected
    }
  }
}
