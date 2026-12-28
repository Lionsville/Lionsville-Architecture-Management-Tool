// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The board read as a schematic (ADR-0053), in the canvas's place: the same view, on the
 * same day, with the same thing selected. Loaded when it is first asked for.
 */
import { lazy, Suspense, useMemo } from 'react';
import Box from '@mui/material/Box';
import { findContainerDiagram } from '../model/containerDiagram';
import { today } from '../model/lifecycle';
import type { DesignDiagram } from '../model/types';
import { schematicOf } from '../schematic/schematic';
import { layoutSchematic } from '../schematic/schematicLayout';
import { schematicSvg } from '../schematic/ui/schematicExport';
import type { Translate } from '../i18n/strings';
import type { EditorParts } from './editorParts';
import { downloadBlob } from './useExport';
import { EMPTY_SELECTION } from './useEditorState';

const SchematicView = lazy(async () => ({ default: (await import('../schematic/ui/SchematicView')).SchematicView }));

export function BoardSchematic({ parts, diagram }: { parts: EditorParts; diagram: DesignDiagram }) {
  const { state, board, view, panel } = parts;
  const selected = useMemo(() => new Set(state.selection.elementIds), [state.selection.elementIds]);
  return (
    <Box data-testid="board-schematic" sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', position: 'relative', '& > *': { flex: 1, minWidth: 0 } }}>
      <Suspense fallback={null}>
        <SchematicView
          model={state.model}
          diagram={diagram}
          day={diagram.asOf ?? today()}
          level={view.schematicLevel}
          onLevel={view.setSchematicLevel}
          selectedIds={selected}
          onSelect={(elementIds) => panel.choose({ ...EMPTY_SELECTION, elementIds })}
          onOpen={(elementId) => {
            const under = findContainerDiagram(state.model, elementId);
            if (under && under.id !== diagram.id) parts.props.document.onActiveDiagramChange(under.id);
          }}
          onOpenDetailed={(focus) => {
            if (focus && focus.length > 0) panel.choose({ ...EMPTY_SELECTION, elementIds: focus });
            board.readAs('detailed');
          }}
        />
      </Suspense>
    </Box>
  );
}

/** The schematic as a file: a drawing that stays sharp at any size, in the light the page is printed in. */
export function exportSchematic(parts: EditorParts, diagram: DesignDiagram, t: Translate): void {
  const schematic = schematicOf(parts.state.model, diagram, { day: diagram.asOf ?? today(), t });
  const svg = schematicSvg(schematic, layoutSchematic(schematic, { level: parts.view.schematicLevel, t }), 'light');
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${diagram.name} · ${t('bar.schematic')}.svg`);
}
