// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV
// @vitest-environment jsdom

/**
 * Every page over a view gives the view back (ADR-0033), through the whole
 * shell: a press on the view's tab leaves whichever page is up, a view made
 * from under a page is what shows, and a page closed by the person on it goes
 * back to where it was opened from.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { AgentAnswer, AgentRequest } from '../agent/tools'
import { laidOut } from '../model/testFixtures'
import { installFlowMocks } from '../editor/flowTestSetup'
import type { ScopeSnapshot } from '../projects/scope'
import type { AgentGateway } from '../ports/AgentGateway'
import { heldRepositories } from './testing/heldRepositories'
import { placePage, placePageNow } from './testing/placePage'
import { renderApp } from './testing/renderShell'

beforeAll(() => installFlowMocks())
afterEach(() => cleanup())
beforeEach(() => { window.history.replaceState(null, '', '/') })

const application = (id: string, name: string) => ({ id, kind: 'application' as const, name, lifecycle: 'live' as const, isManaged: true, aspects: {} })
const TREE = (): ScopeSnapshot[] => [
  { path: '', model: { name: 'Acme Logistics', elements: [], relations: [], diagrams: [] }, activeDiagramId: '', logoLibrary: [] },
  {
    path: 'depot',
    model: {
      name: 'Depot',
      elements: [application('wms', 'Warehouse system'), { ...application('api', 'Stock API'), kind: 'component', parentId: 'wms', category: 'Services' }],
      relations: [],
      diagrams: [
        laidOut({ id: 'l7', kind: 'layer7', name: 'The board', placements: [{ id: 'wms', x: 0, y: 0 }] }),
        laidOut({ id: 'l8', kind: 'layer7', name: 'Another', placements: [] }),
        { ...laidOut({ id: 'c1', kind: 'container', name: 'Inside', placements: [{ id: 'wms', x: 0, y: 0 }, { id: 'api', x: 40, y: 40 }] }), applicationElementId: 'wms' },
      ],
      decisions: [{ id: 'adr-1', number: 1, title: 'One warehouse', status: 'proposed', date: '2026-09-01', body: 'One.', signers: [] }],
    },
    activeDiagramId: 'l7',
    logoLibrary: [],
  },
]

function wire() {
  let handler: ((request: AgentRequest) => Promise<AgentAnswer>) | undefined
  const connected = { kind: 'connected' as const, port: 51733, token: 't'.repeat(24), client: { name: 'Claude Code', version: '1' } }
  const gateway: AgentGateway = {
    id: 'fake',
    on(next) { handler = next; return () => { if (handler === next) handler = undefined } },
    status: () => Promise.resolve(connected), onStatus: () => () => {},
    configure: () => Promise.resolve(connected), newToken: () => Promise.resolve(connected),
  }
  let n = 0
  return { gateway, bound: () => handler !== undefined, ask: (tool: string, args: unknown = {}) => handler!({ id: `r${++n}`, tool, args }) }
}
const parsed = (answer: AgentAnswer): Record<string, unknown> => {
  if (!answer.ok || answer.content[0].type !== 'text') throw new Error(`refused: ${JSON.stringify(answer)}`)
  return JSON.parse(answer.content[0].text)
}


async function onTheBoard() {
  const agent = wire()
  const view = renderApp({ agent: agent.gateway, repositories: heldRepositories(TREE()), boot: { initialProject: undefined } })
  await waitFor(() => expect(agent.bound()).toBe(true))
  await screen.findByTestId('organisation-cards')
  const open = async (to: Record<string, unknown>) => { expect(parsed(await agent.ask('app.open', { scope: 'depot', ...to })).arrived).toBe(true) }
  await open({ page: 'board', id: 'l7' })
  await selected('The board')
  await settledOn('board/l7')
  return { ...view, ...agent, open }
}
const settledOn = (place: string) => waitFor(() => expect(window.location.hash).toBe(`#/depot/-/${place}`))
const tabs = () => within(screen.getByTestId('frame-views'))
const selected = (name: string) => tabs().findByRole('tab', { name, selected: true })
const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' })
const gone = () => waitFor(() => expect(placePageNow()).toBeNull())

const PAGES: [string, Record<string, unknown>, string][] = [
  ['Documentation', { page: 'document', id: 'wms' }, 'document/wms'],
  ['History', { page: 'history' }, 'history'],
  ['Preferences', { page: 'preferences' }, 'preferences'],
]

describe('a view’s tab, pressed while a page is up', () => {
  it.each(PAGES)('leaves %s for the view under it, and for another view', async (_name, page, address) => {
    const { open } = await onTheBoard()
    await open(page)
    await placePage()
    await settledOn(address)
    fireEvent.click(tabs().getByRole('tab', { name: 'The board' }))
    await gone()
    await selected('The board')
    await settledOn('board/l7')
    await open(page)
    await placePage()
    fireEvent.click(tabs().getByRole('tab', { name: 'Another' }))
    await gone()
    await selected('Another')
    await settledOn('board/l8')
  })

  it('leaves Documentation by a container view’s own name, and by the way up from it', async () => {
    const { open } = await onTheBoard()
    await open({ page: 'board', id: 'c1' })
    await open({ page: 'document', id: 'wms' })
    await placePage()
    fireEvent.click(await screen.findByTestId('this-view'))
    await gone()
    await settledOn('board/c1')
    await open({ page: 'document', id: 'wms' })
    await placePage()
    fireEvent.click(screen.getByTestId('level-up'))
    await gone()
    await settledOn('board/l7')
  })

  it('says on the tab that it is the way back, while a page is up and only then', async () => {
    const { open } = await onTheBoard()
    const board = () => tabs().getByRole('tab', { name: 'The board' })
    expect(board().textContent).not.toContain('‹')
    await open({ page: 'decisions' })
    await placePage()
    await waitFor(() => expect(board().textContent).toContain('‹ The board'))
    expect(tabs().getByRole('tab', { name: 'Another' }).textContent).not.toContain('‹')
    fireEvent.mouseOver(within(board()).getByText('The board', { exact: false }))
    expect(await screen.findByRole('tooltip', { name: 'Back to The board' })).toBeDefined()
  })
})

describe('a view made while a page is up', () => {
  const choose = async (kind: RegExp) => {
    fireEvent.click(screen.getByTestId('tab-new-view'))
    fireEvent.click(await screen.findByRole('button', { name: kind }))
  }

  it.each([['decisions', { page: 'decisions' }], ['documentation', { page: 'document', id: 'wms' }]])('shows a new landscape over %s once it is named, and Cancel keeps the page', async (_name, page) => {
    const { open } = await onTheBoard()
    await open(page)
    await placePage()
    await choose(/^Landscape/)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(placePageNow()).not.toBeNull()
    await choose(/^Landscape/)
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Next year' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await gone()
    await selected('Next year')
  })

  it('shows a new sheet, and a duplicate', async () => {
    const { open } = await onTheBoard()
    await open({ page: 'decisions' })
    await placePage()
    await choose(/^Business architecture/)
    await gone()
    await selected('Business architecture')
    await open({ page: 'decisions' })
    await placePage()
    fireEvent.click(screen.getByTestId('tab-menu-l8'))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Duplicate view/ }))
    await gone()
    await selected('Another (copy)')
  })
})

describe('a page closed by the person on it', () => {
  it('Documentation stays under the question of a delete: Cancel keeps it, a yes closes it', async () => {
    const { open } = await onTheBoard()
    await open({ page: 'document', id: 'wms' })
    const page = await placePage()
    const ask = async () => {
      fireEvent.click(within(page).getAllByRole('button', { name: /^More/ }).at(-1)!)
      fireEvent.click(await screen.findByRole('menuitem', { name: /delete/i }))
      return screen.findByRole('dialog')
    }
    fireEvent.click(within(await ask()).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(placePageNow()).toBe(page)
    fireEvent.click(within(await ask()).getByRole('button', { name: /^Remove from/ }))
    await gone()
    await settledOn('board/l7')
  })

  it('History goes back to the decision it was opened from', async () => {
    const { open } = await onTheBoard()
    await open({ page: 'decisions', id: 'adr-1' })
    await settledOn('decisions/adr-1')
    fireEvent.click(await screen.findByRole('button', { name: /^History/ }))
    await settledOn('history')
    escape()
    await settledOn('decisions/adr-1')
  })

  it('a scope’s settings go back to the view they were opened from, and to the home from the home', async () => {
    const { open } = await onTheBoard()
    await open({ page: 'settings' })
    await settledOn('settings')
    await placePage()
    escape()
    await selected('The board')
    await settledOn('board/l7')
    await open({ page: 'home' })
    await settledOn('home')
    await open({ page: 'settings' })
    await settledOn('settings')
    escape()
    await settledOn('home')
  })
})

describe('the layers of an application, in the board’s place', () => {
  const layers = async () => {
    const { open } = await onTheBoard()
    await open({ page: 'board', id: 'c1' })
    fireEvent.click(await screen.findByRole('button', { name: 'Arrange' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Edit layers/ }))
    await screen.findByTestId('layers-page')
  }
  const back = () => waitFor(() => expect(screen.queryByTestId('layers-page')).toBeNull())

  it('are left by the view’s name', async () => {
    await layers()
    fireEvent.click(screen.getByTestId('this-view'))
    await back()
  })

  it('are left by Escape from outside them, but not from a field there', async () => {
    await layers()
    const find = document.createElement('input')
    document.body.append(find)
    fireEvent.keyDown(find, { key: 'Escape' })
    expect(screen.getByTestId('layers-page')).toBeDefined()
    find.remove()
    fireEvent.keyDown(screen.getByTestId('this-view'), { key: 'Escape' })
    await back()
  })
})
