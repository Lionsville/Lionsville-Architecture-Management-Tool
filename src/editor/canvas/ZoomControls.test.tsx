// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
/** The board's dock at its own range (ADR-0053): Fit always shows all of it, and says so. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { renderShell } from '../../app/testing/renderShell'
import { ZoomControls } from './ZoomControls'

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.textSize
})

describe('the board’s dock', () => {
  it('promises all of the board, at any text size', async () => {
    document.documentElement.dataset.textSize = '150'
    renderShell(<ReactFlowProvider><ZoomControls /></ReactFlowProvider>)
    fireEvent.mouseOver(screen.getByTestId('zoom-fit'))
    expect((await screen.findByRole('tooltip')).textContent).toContain('Show all of it')
  })
})
