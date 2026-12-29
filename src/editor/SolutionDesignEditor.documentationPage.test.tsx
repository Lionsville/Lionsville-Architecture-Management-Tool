// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
/**
 * The documentation page on a scope with no board.
 *
 * An organisation's views are a sheet and a map, so the editor has no canvas
 * to draw and says so — but its capabilities and stakeholders have pages,
 * and the sheet's *Details ›* is the way to them. The host's request names
 * the sheet, and the page lists the sheet's neighbours down its left.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { HostedEditor } from './testing/editorHost';
import type { EditorHostState, HostedEditorProps } from './testing/editorHost';
import { installFlowMocks } from './flowTestSetup';
import type { DesignModel } from '../model/types';

beforeAll(() => installFlowMocks());
afterEach(() => cleanup());

const element = (id: string, kind: 'function' | 'actor', name: string) => ({
  id, kind, name, lifecycle: 'live' as const, isManaged: false, aspects: {},
});

function model(): DesignModel {
  return {
    name: 'Acme',
    diagrams: [{ id: 'sh-1', kind: 'sheet', name: 'Business architecture', members: [], geometry: { nodes: [] } }],
    elements: [element('billing', 'function', 'Billing'), element('rating', 'function', 'Rating'), element('ops', 'actor', 'Operations')],
    relations: [],
  };
}

function renderEditor(overrides: Partial<HostedEditorProps> = {}) {
  const host = { current: undefined as unknown as EditorHostState };
  const props: HostedEditorProps = {
    model: model(),
    activeDiagramId: undefined,
    onActiveDiagramChange: vi.fn(),
    onCreateContainerDiagram: vi.fn(),
    onCreateLayer7Diagram: vi.fn(),
    ...overrides,
  };
  return render(
    <ThemeProvider theme={createTheme()}>
      <HostedEditor {...props} hostRef={host} />
    </ThemeProvider>,
  );
}

/** One move in one go, as an agent's `app.open` is: the page over this one left, and this one's opened. */
describe('the documentation page, opened as another is left', () => {
  it('stays open for an element drawn on no board', () => {
    const view = renderEditor();
    expect(screen.queryByTestId('doc-content')).toBeNull();
    view.rerender(
      <ThemeProvider theme={createTheme()}>
        <HostedEditor
          model={model()} activeDiagramId={undefined} onActiveDiagramChange={vi.fn()} onCreateContainerDiagram={vi.fn()} onCreateLayer7Diagram={vi.fn()}
          hostRef={{ current: undefined as unknown as EditorHostState }}
          documentationRequest={{ elementId: 'rating', diagramId: 'sh-1', nonce: 1 }} leaveDocumentation={{ nonce: 1 }}
        />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('doc-content')).toBeTruthy();
  });
});

describe('the documentation page where there is no board', () => {
  it('opens on the element the host named, listing the sheet’s own neighbours', () => {
    renderEditor({ documentationRequest: { elementId: 'rating', diagramId: 'sh-1', nonce: 1 } });
    expect(screen.getByRole('heading', { name: 'Rating' })).toBeTruthy();
    // The sheet's trees down the left, not a board's applications.
    const nav = within(screen.getByTestId('doc-nav'));
    expect(nav.getByText('Billing')).toBeTruthy();
    expect(nav.getByText('Operations')).toBeTruthy();
  });

  it('draws nothing but the notice without a request', () => {
    renderEditor();
    expect(screen.queryByRole('heading', { name: 'Rating' })).toBeNull();
  });

  it('asks before it deletes, over the page: Cancel keeps the page, and a yes closes it with the element', async () => {
    const host = { current: undefined as unknown as EditorHostState };
    render(
      <ThemeProvider theme={createTheme()}>
        <HostedEditor
          model={model()} activeDiagramId={undefined} onActiveDiagramChange={vi.fn()} onCreateContainerDiagram={vi.fn()} onCreateLayer7Diagram={vi.fn()}
          hostRef={host} documentationRequest={{ elementId: 'rating', diagramId: 'sh-1', nonce: 1 }}
        />
      </ThemeProvider>,
    );
    const ask = async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^More/ }).at(-1)!);
      fireEvent.click(await screen.findByRole('menuitem', { name: /delete/i }));
    };
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    expect(screen.getByTestId('doc-content')).toBeTruthy();
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: /^Delete/ }));
    await waitFor(() => expect(screen.queryByTestId('doc-content')).toBeNull());
  });

  // The host's screen names the page, so it has an address of its own and Back leaves it (ADR-0033).
  it('tells the host which element’s page is up, and that none is once it closes', () => {
    const onDocumentation = vi.fn();
    renderEditor({ documentationRequest: { elementId: 'rating', diagramId: 'sh-1', nonce: 1 }, onDocumentation });
    expect(onDocumentation).toHaveBeenLastCalledWith('rating');
    fireEvent.click(screen.getByRole('button', { name: 'Close documentation' }));
    expect(onDocumentation).toHaveBeenLastCalledWith(undefined);
  });
});
