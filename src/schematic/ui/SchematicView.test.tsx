// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV
// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { axeFindings } from '../../app/testing/axe'
import { renderShell } from '../../app/testing/renderShell'
import { installReactFlowMocks } from '../../editor/reactFlowTestSetup'
import { modelOf, atlas, landscape } from '../testing/atlas'
import { SchematicView } from './SchematicView'
import type { SchematicViewProps } from './SchematicView'

beforeAll(installReactFlowMocks)
afterEach(cleanup)

const show = (over: Partial<SchematicViewProps> = {}) => {
  const props = {
    ...atlas(), level: 2 as const, onLevel: vi.fn(), onSelect: vi.fn(), onOpen: vi.fn(), onOpenDetailed: vi.fn(), ...over,
  }
  return { ...renderShell(<SchematicView {...props} />), props }
}
const tile = (name: string) => screen.getByRole('button', { name })
const dimmed = (name: string) => tile(name).hasAttribute('data-dimmed')

describe('a schematic on the canvas', () => {
  it('draws every part and says the same as headings and lists', async () => {
    show()
    for (const name of ['Line planner', 'Planner screen', 'Timetable solver', 'Traffic feed']) expect(tile(name)).toBeTruthy()
    const outline = screen.getByRole('heading', { name: 'What the schematic shows' }).parentElement as HTMLElement
    expect(within(outline).getAllByRole('heading', { level: 3 }).map((one) => one.textContent)).toEqual(['People', 'Screens', 'Services', 'Planning', 'Data in', 'Works with', 'Main flows'])
    expect(within(outline).getAllByRole('heading', { level: 4 }).map((one) => one.textContent)).toContain('Network')
    expect(within(outline).getByText('Loader')).toBeTruthy()
    expect(await axeFindings()).toEqual([])
  })

  it('lets what a part does not talk to recede while it is pointed at, or has the focus', () => {
    show()
    fireEvent.mouseEnter(tile('Archive of runs'))
    expect(dimmed('Timetable solver')).toBe(false)
    expect(dimmed('Raw store')).toBe(true)
    fireEvent.mouseLeave(tile('Archive of runs'))
    expect(dimmed('Raw store')).toBe(false)
    fireEvent.focus(tile('Raw store'))
    expect(dimmed('Loader')).toBe(false)
    expect(dimmed('Archive of runs')).toBe(true)
    fireEvent.blur(tile('Raw store'))
    expect(dimmed('Archive of runs')).toBe(false)
  })

  it('picks a part, adds one with a key held, and takes all of a block by its name', () => {
    const { props } = show({ selectedIds: new Set(['web']) })
    expect(tile('Planner screen').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(tile('Loader'))
    expect(props.onSelect).toHaveBeenLastCalledWith(['loader'])
    fireEvent.click(tile('Loader'), { shiftKey: true })
    expect(props.onSelect).toHaveBeenLastCalledWith(['web', 'loader'])
    fireEvent.click(tile('Planner screen'), { metaKey: true })
    expect(props.onSelect).toHaveBeenLastCalledWith([])
    fireEvent.click(tile('Solving'))
    expect(new Set(vi.mocked(props.onSelect).mock.lastCall?.[0])).toEqual(new Set(['solver', 'runs']))
  })

  it('goes into a part with a view under it, by a double press or Enter, and into no other', () => {
    const { model, diagram } = landscape()
    const inner = { id: 'inner', kind: 'container' as const, name: 'Sales, inside', applicationElementId: 'sales', members: [{ id: 'sales' }] }
    const { props } = show({ model: { ...model, diagrams: [diagram, inner] }, diagram })
    const sales = tile('Sales, has a view of its own')
    fireEvent.doubleClick(sales)
    fireEvent.keyDown(sales, { key: 'Enter' })
    expect(vi.mocked(props.onOpen).mock.calls).toEqual([['sales'], ['sales']])
    fireEvent.keyDown(sales, { key: ' ' })
    fireEvent.doubleClick(tile('Ledger'))
    fireEvent.keyDown(tile('Ledger'), { key: 'Enter' })
    expect(props.onOpen).toHaveBeenCalledTimes(2)
  })

  it('lists the lines behind an arrow, and shows them on the board', async () => {
    const { props } = show()
    fireEvent.click(tile('Data in to City systems: 3 flows · reads road works'))
    const lines = await screen.findByRole('dialog', { name: 'Data in to City systems' })
    expect(within(lines).getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      'Loader → Traffic feedreads traffic [REST]', 'Loader → Ticket salesreads sales [SFTP]', 'Loader → Road worksreads road works [REST]',
    ])
    fireEvent.click(within(lines).getByRole('button', { name: 'Show on the board' }))
    expect(props.onOpenDetailed).toHaveBeenCalledWith(['loader', 'traffic', 'tickets', 'works'])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says how many flows it left out, and which', async () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: /flows not drawn$/ }))
    const lines = await screen.findByRole('dialog')
    expect(within(lines).getByText('Loader → Raw store')).toBeTruthy()
    expect(within(lines).getByText('Payroll → Timetable API', { exact: false })).toBeTruthy()
  })

  it('asks for another level, and draws the one it is given', () => {
    const { props } = show({ level: 1 })
    expect(screen.queryByRole('button', { name: 'Loader' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Data in' })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Details' }))
    expect(props.onLevel).toHaveBeenCalledWith(3)
    fireEvent.click(screen.getByRole('button', { name: 'Open the full board' }))
    expect(props.onOpenDetailed).toHaveBeenCalledWith()
  })

  it('zooms by its dock past where a board stops', () => {
    show()
    const zoom = screen.getByTestId('schematic-zoom')
    for (let press = 0; press < 12; press += 1) fireEvent.click(within(zoom).getByTestId('zoom-out'))
    expect(within(zoom).getByTestId('zoom-value').textContent).toBe('5%')
    for (const press of ['zoom-in', 'zoom-fit', 'zoom-home']) fireEvent.click(within(zoom).getByTestId(press))
  })

  it('stands whole in the middle of its room, and again when it says more', () => {
    const room = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 500))
    try {
      const { props, rerender } = show()
      const placed = () => {
        const [, x, y, zoom] = (document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform ?? '').match(/translate\(([-\d.]+)px, ?([-\d.]+)px\) scale\(([\d.]+)\)/)?.map(Number) ?? []
        const page = document.querySelector<HTMLElement>('.react-flow__node-schematicPage')?.style
        return { x, y, width: Number.parseFloat(page?.width ?? '') * zoom, height: Number.parseFloat(page?.height ?? '') * zoom }
      }
      const whole = () => {
        const { x, y, width, height } = placed()
        expect(Math.min(x, y)).toBeCloseTo(0, 3)
        expect(x * 2 + width).toBeCloseTo(1000, 3)
        expect(y * 2 + height).toBeCloseTo(500, 3)
      }
      whole()
      rerender(<SchematicView {...props} level={3} />)
      whole()
    } finally {
      room.mockRestore()
    }
  })

  it('says when there is nothing to draw, in the language that is on', () => {
    const empty = { id: 'none', kind: 'layer7' as const, name: 'Nothing', members: [] }
    renderShell(<SchematicView model={modelOf([], [], [empty])} diagram={empty} level={2} onLevel={() => undefined} />, { language: 'nl' })
    expect(screen.getByText('Nog niets op deze weergave.')).toBeTruthy()
  })
})
