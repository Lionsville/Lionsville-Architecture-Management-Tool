// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { createTheme, ThemeProvider } from '@mui/material/styles'
import type { CategoryPlace, DesignModel } from '../../model/types'
import { diagram, element, model } from '../../model/testFixtures'
import { installFlowMocks } from '../flowTestSetup'
import { HostedEditor } from '../testing/editorHost'

beforeAll(() => installFlowMocks())
afterEach(() => cleanup())

/** The shop in two layers, and two of the hub's containers drawn under it for the lines to them. */
const board = (categories?: CategoryPlace[]): DesignModel => {
  const part = (id: string, parentId: string, category: string) => element(id, { kind: 'component', parentId, category })
  return model({
    elements: [
      element('shop', categories ? { categories } : {}), element('hub'),
      part('web', 'shop', 'Channels'), part('orders', 'shop', 'Services'),
      part('feed', 'hub', 'Ingest'), part('relay', 'hub', 'Distribution'),
    ],
    diagrams: [diagram('d1', {
      kind: 'container', applicationElementId: 'shop',
      placements: ['shop', 'web', 'orders', 'feed', 'relay'].map((id, at) => ({ id, x: at === 0 ? 0 : 200, y: at * 260 })),
    })],
  })
}

describe('the layers behind the containers', () => {
  it.each([
    ['a row per category', undefined],
    ['where the application put them', [{ name: 'Channels', row: 0 }, { name: 'Services', row: 1 }]],
  ])('are the ones of the application the view is about, %s', async (_, categories) => {
    render(
      <ThemeProvider theme={createTheme()}>
        <div style={{ width: '1200px', height: '800px' }}><HostedEditor model={board(categories)} activeDiagramId="d1" /></div>
      </ThemeProvider>,
    )
    await act(async () => {})
    expect(screen.getAllByTestId('category-band').map((band) => band.textContent)).toEqual(['Channels', 'Services'])
  })
})
