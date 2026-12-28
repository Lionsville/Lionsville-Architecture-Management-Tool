// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
/** A board read as a schematic (ADR-0053): the switch, what gives way, and the way back. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import type { DesignModel } from '../model/types';
import { HostedEditor } from './testing/editorHost';
import { installReactFlowMocks } from './reactFlowTestSetup';

beforeAll(installReactFlowMocks);
afterEach(cleanup);

const model = {
  elements: [
    { id: 'shop', kind: 'application', name: 'Webshop', lifecycle: 'live' },
    { id: 'api', kind: 'component', name: 'Order API', lifecycle: 'live', parentId: 'shop', category: 'Services' },
    { id: 'store', kind: 'component', name: 'Order store', lifecycle: 'live', parentId: 'shop', category: 'Data' },
    { id: 'buyer', kind: 'actor', name: 'Buyer', lifecycle: 'live' },
  ],
  relations: [
    { id: 'r1', type: 'flow', sourceId: 'buyer', targetId: 'api' },
    { id: 'r2', type: 'flow', sourceId: 'api', targetId: 'store' },
  ],
  diagrams: [{
    id: 'inside', kind: 'container', name: 'Webshop · containers', applicationElementId: 'shop',
    members: [{ id: 'shop' }, { id: 'api' }, { id: 'store' }, { id: 'buyer' }],
    geometry: { nodes: [{ id: 'shop', x: 0, y: 0 }, { id: 'api', x: 60, y: 60 }, { id: 'store', x: 60, y: 260 }, { id: 'buyer', x: 400, y: 0 }] },
  }],
} as unknown as DesignModel;

describe('a board read as a schematic', () => {
  it('stands in the board’s place, puts the arranging away, writes nothing, and goes back', async () => {
    const host = { current: undefined as never } as { current: { commands: unknown[] } };
    render(
      <ThemeProvider theme={createTheme()}>
        <div style={{ width: '1200px', height: '800px' }}>
          <HostedEditor
            model={model} activeDiagramId="inside" onActiveDiagramChange={vi.fn()}
            onCreateContainerDiagram={vi.fn()} onCreateLayer7Diagram={vi.fn()} hostRef={host as never}
          />
        </div>
      </ThemeProvider>,
    );
    expect(await screen.findByTestId('rf__node-api')).toBeTruthy();
    expect(screen.getByText('Arrange')).toBeTruthy();
    fireEvent.click(screen.getByText('Schematic'));
    expect(await screen.findByTestId('board-schematic')).toBeTruthy();
    expect((await screen.findAllByText('Services', undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
    expect(screen.queryByText('Arrange')).toBeNull();
    fireEvent.click(screen.getByText('Detailed'));
    expect(await screen.findByTestId('rf__node-api')).toBeTruthy();
    expect(host.current.commands).toHaveLength(0);
  }, 20000);
});
