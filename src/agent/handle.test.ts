// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The handler over a session view: which tools are answered, which refusals
 * come first, and how the four renderer-only tools go through the view. The
 * read tier's answers themselves are `answer.test.ts`; the write tier's
 * commands are `commandFor.test.ts`.
 */
import { describe, expect, it, vi } from 'vitest'
import { laidOut } from '../model/testFixtures';
import { DEFAULT_TRANSLATE } from '../i18n/strings'
import { LayoutRefused } from '../layout/layoutRefusal'
import { summarise } from '../model/activity'
import type { StepSummary } from '../model/activity'
import { placeOn } from '../model/commands'
import type { Command } from '../model/commands'
import type { HostModel } from '../model/hostModel'
import type { ImageEntry } from '../model/imageName'
import { idPolicy } from '../model/keys'
import { placedOn, fromArrays, toArrays } from '../model/normalised'
import { placedNodes } from '../model/placement'
import type { Model } from '../model/normalised'
import { apply } from '../model/reducer'
import { handle } from './handle'
import type { SessionView } from './handle'
import { RendererRefused, toBase64 } from './renderer'
import type { RendererView } from './renderer'
import { RESOURCE_LIST, RESOURCE_READ } from './tools'
import type { AgentAnswer } from './tools'

const host: HostModel = {
  name: 'Landscape',
  elements: [{
    id: 'billing', kind: 'application', name: 'Billing', lifecycle: 'live', isManaged: true,
    aspects: {}, description: 'Sends the invoices.',
  }],
  relations: [],
  diagrams: [laidOut({ id: 'l7', kind: 'layer7', name: 'L7', placements: [{ id: 'billing', x: 0, y: 0 }] })],
  decisions: [{ id: 'adr-1', number: 1, title: 'Keep the ledger', status: 'proposed', date: '2026-09-01', body: 'Because.', signers: [] }],
}

/** A renderer that keeps receipts and answers with a three-byte picture. */
function fakeRenderer(over: Partial<RendererView> = {}) {
  const shown: string[] = []
  const focused: string[] = []
  const captured: unknown[] = []
  const renderer: RendererView = {
    show: async (id) => { shown.push(id) },
    tidy: async () => {},
    route: async () => {},
    capture: async (options) => { captured.push(options); return new Uint8Array([1, 2, 3]) },
    focus: (id) => { focused.push(id) },
    ...over,
  }
  return { renderer, shown, focused, captured }
}

/**
 * A session over the real reducer: what the workspace binds, minus React.
 * The stack is the session's own two-line version of it — a step per
 * dispatch, whose origin is the command's — so undo and the log can be tested.
 */
function session(over: Partial<SessionView> = {}): SessionView & {
  model: () => Model
  saved: () => number
  remote: (command: Command, by: string, via?: string) => void
  taken: () => number
} {
  let taken = 0
  let model = fromArrays(host)
  let counter = 0
  let revision = 0
  let saved = 0
  const library: ImageEntry[] = []
  const past: { at: number; origin?: 'agent' | 'remote'; by?: string; via?: string; summary: StepSummary; commands: Command[]; inverse: Command }[] = []
  return {
    model: () => model,
    indexed: () => model,
    current: () => toArrays(model),
    activeDiagramId: () => 'l7',
    scopePath: () => 'acme/landscape',
    ancestorDecisions: () => [],
    blocked: () => undefined,
    dispatch: (command) => {
      const result = apply(model, command)
      if (!result.ok) return undefined
      past.push({ at: 1_700_000_000_000 + past.length, summary: summarise([command], model), commands: [command], inverse: result.inverse, ...(command.origin ? { origin: command.origin } : {}), ...(command.barrier ? { barrier: command.barrier } : {}) })
      model = result.model
      revision += 1
      return toArrays(model)
    },
    ids: idPolicy(() => [...model.order.elements, ...model.order.relations, ...model.order.diagrams]),
    makeId: (prefix) => `${prefix}-new-${++counter}`,
    today: () => '2026-09-07',
    translate: DEFAULT_TRANSLATE,
    containerName: (name) => `${name} · containers`,
    revision: () => revision,
    history: () => past,
    /**
     * As the session's own does: the newest step that is not another author's,
     * stepped over rather than stopped at.
     */
    undoRun: () => {
      taken += 1
      return true
    },
    undo: () => {
      let at = past.length - 1
      while (at >= 0 && past[at].origin === 'remote') at -= 1
      if (at < 0) return
      const [top] = past.splice(at, 1)
      const result = apply(model, top.inverse)
      if (result.ok) { model = result.model; revision += 1 }
    },
    /** A step another author made, landing on this model the way one does. */
    remote: (command: Command, by: string, via?: string) => {
      const result = apply(model, command)
      if (!result.ok) return
      past.push({ at: 1_700_000_000_000 + past.length, summary: summarise([command], model), commands: [command], inverse: result.inverse, origin: 'remote', by, ...(via !== undefined ? { via } : {}) })
      model = result.model
      revision += 1
    },
    images: () => library,
    addImage: (image) => {
      // The workspace puts the bytes where the scope is kept and keeps the entry.
      library.push({ name: image.file, mediaType: image.url.slice(5, image.url.indexOf(';')), size: 70, width: 1, height: 1, contentAddress: `sha256:${'0'.repeat(64)}` })
    },
    save: () => { saved += 1; return Promise.resolve() },
    taken: () => taken,
    saved: () => saved,
    ...over,
  }
}

const parsed = (out: AgentAnswer): Record<string, unknown> => {
  if (!out.ok || out.content[0].type !== 'text') throw new Error(`not an answer: ${JSON.stringify(out)}`)
  return JSON.parse(out.content[0].text)
}

describe('handle', () => {
  it('answers a read tool from the session', async () => {
    const out = await handle({ id: '1', tool: 'project.current', args: {} }, session())
    expect(parsed(out)).toMatchObject({ name: 'Landscape', elements: 1 })
  })

  it('refuses a tool it does not know, naming it', async () => {
    expect(await handle({ id: '1', tool: 'elements.destroy', args: {} }, session()))
      .toEqual({ ok: false, refusal: 'agent.unknownTool', detail: 'elements.destroy' })
  })

  it('still answers a read while the session is blocked', async () => {
    const out = await handle({ id: '1', tool: 'elements.list', args: {} }, session({ blocked: () => 'agent.conflict' }))
    expect(out.ok).toBe(true)
  })

  it('hands bad arguments back as a refusal rather than an answer', async () => {
    expect(await handle({ id: '1', tool: 'element.describe', args: { id: 7 } }, session()))
      .toMatchObject({ ok: false, refusal: 'agent.badArguments' })
  })

  it('answers the layout report without a command, even while blocked', async () => {
    const held = session({ blocked: () => 'agent.conflict' })
    expect(parsed(await handle({ id: '1', tool: 'diagram.inspect', args: {} }, held)))
      .toMatchObject({ diagramId: 'l7', drawn: { elements: 1, connections: 0 } })
    expect(await handle({ id: '2', tool: 'diagram.inspect', args: { diagramId: 'nope' } }, held))
      .toMatchObject({ refusal: 'agent.unknownId' })
  })

  it('dispatches a write at the session and answers with the id it minted', async () => {
    const held = session()
    const out = await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    expect(out).toMatchObject({ ok: true })
    expect(held.model().elements['crm']).toMatchObject({ name: 'CRM', kind: 'application' })
    expect(placedOn(held.model().diagrams['l7'], 'crm')).toMatchObject({ zone: 'landscape' })
  })

  it('sets what an application uses through the session, answering with the revision (ADR-0020)', async () => {
    const held = session()
    await handle({ id: '1', tool: 'element.add', args: { name: 'Message brokering', kind: 'platformService' } }, held)
    const out = await handle({ id: '2', tool: 'technology.use', args: { elementId: 'billing', targetIds: ['message-brokering'] } }, held)
    expect(parsed(out)).toMatchObject({ uses: ['message-brokering'], revision: 2 })
    expect(Object.values(held.model().relations).some((row) => row.type === 'uses' && row.sourceId === 'billing')).toBe(true)
    // A target this scope holds that is not technology, with the writer's own key.
    await handle({ id: '3', tool: 'element.add', args: { name: 'CRM' } }, held)
    expect(await handle({ id: '4', tool: 'technology.use', args: { elementId: 'billing', targetIds: ['crm'] } }, held))
      .toMatchObject({ ok: false, refusal: 'command.technologyEnds' })
  })

  it('refuses a write while the session is blocked, and changes nothing', async () => {
    const held = session({ blocked: () => 'agent.conflict' })
    expect(await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held))
      .toEqual({ ok: false, refusal: 'agent.conflict' })
    expect(held.model().elements['crm']).toBeUndefined()
  })

  it('passes the reducer’s own refusal through with its key', async () => {
    // The builder checks what it can; a connection whose end has gone between
    // the check and the reducer is the reducer's to refuse, and its key comes
    // back as it is.
    const held = session({
      dispatch: () => undefined,
      indexed: () => ({ ...fromArrays(host), elements: {} }),
    })
    expect(await handle({ id: '1', tool: 'element.remove', args: { id: 'billing' } }, held))
      .toEqual({ ok: false, refusal: 'agent.unknownId', detail: 'element billing' })
  })

  it('switches to a diagram it created, the way the shell does', async () => {
    const switched: string[] = []
    const base = session()
    const held = session({
      ...base,
      dispatch: (command, options) => {
        if (options?.activeDiagramId) switched.push(options.activeDiagramId)
        return base.dispatch(command, options)
      },
    })
    const out = await handle({ id: '1', tool: 'diagram.create', args: { kind: 'layer7', name: 'Second' } }, held)
    expect(out.ok).toBe(true)
    expect(switched).toEqual(['l7-new-1'])
  })
})

describe('a comment removed, as the source says who moderates (ADR-0037 §5)', () => {
  /** A session where Tom has commented on the decision, and the agent acts for Eva. */
  function commented(over: Partial<SessionView> = {}) {
    const held = session({ me: () => 'pe-eva', ...over })
    held.remote({
      type: 'comment.add',
      comment: { id: 'cm-tom', about: { kind: 'decision', id: 'adr-1' }, by: { person: 'pe-tom' }, at: '2026-10-16T09:00:00Z', body: 'Why now?' },
    }, 'tom')
    return held
  }
  const remove = (held: SessionView, id: string) => handle({ id: '1', tool: 'comment.remove', args: { id } }, held)

  it('refuses somebody else’s comment where the person may not moderate, before anything is written', async () => {
    const held = commented({ mayModerate: () => false })
    const out = await remove(held, 'cm-tom')
    expect(out).toMatchObject({ ok: false, refusal: 'agent.mayNotModerate' })
    expect(held.model().comments?.['cm-tom']?.removed).toBeUndefined()
  })

  it('removes the person’s own comment all the same', async () => {
    const held = commented({ mayModerate: () => false })
    expect((await handle({ id: '1', tool: 'comment.add', args: { about: { kind: 'decision', id: 'ADR-0001' }, body: 'Mine' } }, held)).ok).toBe(true)
    expect((await remove(held, 'cm-new-1')).ok).toBe(true)
  })

  it('removes anybody’s where the source says the person moderates, or says nothing — every core source', async () => {
    for (const over of [{ mayModerate: () => true }, {}]) {
      const held = commented(over)
      expect((await remove(held, 'cm-tom')).ok).toBe(true)
      expect(held.model().comments?.['cm-tom']?.removed).toMatchObject({ by: { person: 'pe-eva' } })
    }
  })
})

describe('the session’s own: revision, the log, undo, save', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

  it('says the revision on the orientation answer and on every mutation', async () => {
    const held = session()
    expect(parsed(await handle({ id: '1', tool: 'project.current', args: {} }, held))).toMatchObject({ revision: 0 })
    expect(parsed(await handle({ id: '2', tool: 'element.add', args: { name: 'CRM' } }, held))).toMatchObject({ id: 'crm', revision: 1 })
    expect(parsed(await handle({ id: '3', tool: 'project.current', args: {} }, held))).toMatchObject({ revision: 1 })
  })

  it('refuses a write decided against a revision the project has left, and takes one that matches', async () => {
    const held = session()
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    expect(await handle({ id: '2', tool: 'element.update', args: { id: 'crm', vendor: 'x', ifRevision: 0 } }, held))
      .toMatchObject({ refusal: 'agent.stale', detail: 'the project is at revision 1, not 0' })
    expect(held.model().elements.crm).not.toHaveProperty('vendor')
    expect((await handle({ id: '3', tool: 'element.update', args: { id: 'crm', vendor: 'x', ifRevision: 1 } }, held)).ok).toBe(true)
    expect(held.model().elements.crm.vendor).toBe('x')
  })

  it('lists the steps newest first, saying whose each was and what it did', async () => {
    const held = session()
    held.dispatch({ type: 'element.update', id: 'billing', patch: { vendor: 'Kestrel' } })
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    const out = parsed(await handle({ id: '2', tool: 'activity.list', args: {} }, held)) as { total: number; steps: Record<string, unknown>[] }
    expect(out.total).toBe(2)
    expect(out.steps.map((s) => [s.by, s.what])).toEqual([['agent', 'Added CRM'], ['person', 'Changed Billing']])
    expect(out.steps[0]).toMatchObject({ key: 'activity.elementAdded', name: 'CRM', commands: 1 })
    expect((parsed(await handle({ id: '3', tool: 'activity.list', args: { limit: 1 } }, held)) as { steps: unknown[] }).steps).toHaveLength(1)
  })

  /**
   * A step another author made says who, and — where the step said so — what
   * they made it with: a field of its own, for the reason `by` is not an enum.
   * An agent reading the log can then tell one author's two clients apart, and
   * cannot invent the answer from a name.
   */
  it('names another author and the client they made the step with', async () => {
    const held = session()
    held.remote({ type: 'element.update', id: 'billing', patch: { vendor: 'Theirs' } }, 'A. Author', 'their client')
    held.remote({ type: 'element.update', id: 'billing', patch: { vendor: 'Also theirs' } }, 'B. Bee')
    const out = parsed(await handle({ id: '1', tool: 'activity.list', args: {} }, held)) as { steps: Record<string, unknown>[] }
    expect(out.steps[1]).toMatchObject({ by: 'A. Author', via: 'their client' })
    // Nobody said which client the second was made with, so nothing says one.
    expect(out.steps[0].by).toBe('B. Bee')
    expect(out.steps[0]).not.toHaveProperty('via')
  })

  it('takes a whole session back as one step while its steps are the newest (ADR-0019, amended)', async () => {
    const held = session()
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    await handle({ id: '2', tool: 'element.add', args: { name: 'ERP' } }, held)
    const out = parsed(await handle({ id: '3', tool: 'undo', args: { session: true } }, held))
    expect(out).toMatchObject({ undone: ['Added ERP', 'Added CRM'], asOneStep: true })
    expect(held.taken()).toBe(1)
  })

  it('refuses a whole session with somebody else\'s step on top', async () => {
    const held = session()
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    held.dispatch({ type: 'diagram.rename', id: 'l7', name: 'Mine' })
    expect(await handle({ id: '2', tool: 'undo', args: { session: true } }, held)).toMatchObject({ refusal: 'agent.notYours' })
  })

  it('undoes the newest steps while they are an agent’s, and stops at a person’s', async () => {
    const held = session()
    held.dispatch({ type: 'element.update', id: 'billing', patch: { vendor: 'Kestrel' } })
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    await handle({ id: '2', tool: 'element.add', args: { name: 'ERP' } }, held)
    const out = parsed(await handle({ id: '3', tool: 'undo', args: { steps: 5 } }, held))
    expect(out).toMatchObject({ undone: ['Added ERP', 'Added CRM'], stopped: 'the next step is a person\'s' })
    expect(held.model().elements.crm).toBeUndefined()
    expect(held.model().elements.billing.vendor).toBe('Kestrel')
    expect(await handle({ id: '4', tool: 'undo', args: {} }, held)).toMatchObject({ refusal: 'agent.notYours' })
    expect(await handle({ id: '5', tool: 'undo', args: {} }, session())).toMatchObject({ refusal: 'agent.badArguments' })
  })

  /**
   * Somebody else has been editing the same scope. Their step is on the stack
   * because it happened, and it is not the agent's to take back — but it does
   * not make the agent's own step underneath it un-undoable either, which is
   * exactly what ⌘Z does for the person at the keyboard.
   */
  it('steps over another author\u2019s step and takes back its own underneath', async () => {
    const held = session()
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    held.remote({ type: 'element.update', id: 'billing', patch: { vendor: 'Theirs' } }, 'A. Author')
    const out = parsed(await handle({ id: '2', tool: 'undo', args: {} }, held))
    expect(out).toMatchObject({ undone: ['Added CRM'] })
    expect(held.model().elements.crm).toBeUndefined()
    // Theirs stands, and there is nothing of ours left to ask for.
    expect(held.model().elements.billing.vendor).toBe('Theirs')
    expect(await handle({ id: '3', tool: 'undo', args: {} }, held))
      .toMatchObject({ refusal: 'agent.badArguments' })
  })

  /**
   * A step that wrote two scopes has only half of itself on this stack
   * (ADR-0012 §10), so the agent gets the answer the person gets at ⌘Z.
   */
  it('stops at a step that crossed two scopes, and says so', async () => {
    const held = session()
    held.dispatch({
      type: 'element.link', id: 'billing', name: 'Billing', ref: 'acme',
      origin: 'agent', barrier: 'gesture.barrier',
    })
    await handle({ id: '1', tool: 'element.add', args: { name: 'CRM' } }, held)
    const out = parsed(await handle({ id: '2', tool: 'undo', args: { steps: 3 } }, held))
    expect(out).toMatchObject({ undone: ['Added CRM'], stopped: 'the next step crossed two scopes' })
    expect(await handle({ id: '3', tool: 'undo', args: {} }, held))
      .toMatchObject({ refusal: 'gesture.barrier' })
    expect(held.model().elements.billing.ref).toBe('acme')
  })

  it('saves through the session, and turns a refusal into a key', async () => {
    const held = session()
    expect(parsed(await handle({ id: '1', tool: 'project.save', args: {} }, held))).toEqual({ saved: true, revision: 0 })
    expect(held.saved()).toBe(1)
    const failing = session({ save: () => Promise.reject(new Error('disk full')) })
    expect(await handle({ id: '2', tool: 'project.save', args: {} }, failing)).toEqual({ ok: false, refusal: 'agent.saveFailed', detail: 'disk full' })
  })

  it('takes a picture in as base64 or a data URL, names it, and lists it with who shows it', async () => {
    const held = session()
    const out = parsed(await handle({ id: '1', tool: 'image.upload', args: { name: 'Target state.png', data: PNG, type: 'image/png' } }, held)) as { file: string; markdown: string; bytes: number }
    expect(out.file).toMatch(/^target-state-[a-z0-9]+\.png$/)
    expect(out.markdown).toBe(`![Target state.png](image:${out.file})`)
    expect(out.bytes).toBe(70)
    expect(held.images()[0]).toMatchObject({ name: out.file, mediaType: 'image/png' })
    const asUrl = parsed(await handle({ id: '2', tool: 'image.upload', args: { name: 'deck', data: `data:image/webp;base64,${PNG}` } }, held)) as { file: string }
    expect(asUrl.file).toMatch(/^deck-[a-z0-9]+\.webp$/)
    // Shown by a description, once one refers to it.
    await handle({ id: '3', tool: 'element.update', args: { id: 'billing', description: `See ![](image:${out.file})` } }, held)
    const listed = parsed(await handle({ id: '4', tool: 'images.list', args: {} }, held)) as { images: { file: string; usedBy: string[] }[] }
    expect(listed.images.map((i) => [i.file, i.usedBy])).toEqual([[out.file, ['Billing']], [asUrl.file, []]])
  })

  it('refuses a picture it cannot take', async () => {
    const held = session()
    expect(await handle({ id: '1', tool: 'image.upload', args: { name: 'x', data: PNG } }, held)).toMatchObject({ refusal: 'agent.badArguments' })
    expect(await handle({ id: '2', tool: 'image.upload', args: { name: 'x', data: 'not base64!', type: 'image/png' } }, held)).toMatchObject({ refusal: 'agent.badArguments' })
    expect(await handle({ id: '3', tool: 'image.upload', args: { name: 'x', data: `data:image/gif;base64,${PNG}` } }, held)).toMatchObject({ refusal: 'agent.badArguments' })
    const big = 'A'.repeat(3 * 1024 * 1024)
    expect(await handle({ id: '4', tool: 'image.upload', args: { name: 'x', data: big, type: 'image/png' } }, held)).toMatchObject({ refusal: 'agent.tooLarge' })
    expect(held.images()).toHaveLength(0)
  })

  /**
   * A build with no window keeps no pictures, so the honest answer is the key
   * that says so rather than bytes accepted and dropped. `addImage` absent is
   * how the handler is told, the way `renderer` absent is for the see tier.
   */
  it('refuses a picture where there is nowhere to keep one', async () => {
    const held = session()
    const noPictures = { ...held, addImage: undefined }
    expect(await handle({ id: '1', tool: 'image.upload', args: { name: 'x', data: PNG, type: 'image/png' } }, noPictures))
      .toMatchObject({ refusal: 'agent.noScreen' })
    expect(held.images()).toHaveLength(0)
  })
})

describe('batch', () => {
  it('lands every step as one transaction, each built on the one before, and answers per step', async () => {
    const held = session()
    const out = parsed(await handle({ id: '1', tool: 'batch', args: { steps: [
      { tool: 'element.add', args: { name: 'CRM' } },
      { tool: 'element.add', args: { name: 'CRM' } },
      { tool: 'connect', args: { sourceId: 'crm', targetId: 'billing', label: 'orders' } },
      { tool: 'placeNextTo', args: { elementId: 'crm-2', anchorId: 'billing' } },
    ] } }, held)) as { steps: Record<string, unknown>[]; revision: number }
    expect(out.steps.map((s) => s.id ?? s.elementId)).toEqual(['crm', 'crm-2', expect.any(String), 'crm-2'])
    expect(out.revision).toBe(1)
    expect(held.history()).toHaveLength(1)
    expect(held.history()[0].origin).toBe('agent')
    expect(Object.keys(held.model().elements)).toEqual(['billing', 'crm', 'crm-2'])
    expect(Object.values(held.model().relations)[0]).toMatchObject({ sourceId: 'crm', targetId: 'billing', label: 'orders' })
  })

  it('lands nothing when a step is refused, and says which', async () => {
    const held = session()
    expect(await handle({ id: '1', tool: 'batch', args: { steps: [
      { tool: 'element.add', args: { name: 'CRM' } },
      { tool: 'connect', args: { sourceId: 'crm', targetId: 'ghost' } },
    ] } }, held)).toEqual({ ok: false, refusal: 'agent.unknownId', detail: 'steps[1]: element ghost' })
    expect(held.model().elements.crm).toBeUndefined()
    expect(await handle({ id: '2', tool: 'batch', args: { steps: [{ tool: 'diagram.render' }] } }, held))
      .toMatchObject({ refusal: 'agent.badArguments', detail: 'steps[0]: diagram.render cannot be part of a batch' })
    expect(await handle({ id: '3', tool: 'batch', args: { steps: [{ tool: 'batch', args: { steps: [] } }] } }, held))
      .toMatchObject({ refusal: 'agent.badArguments' })
    expect(await handle({ id: '4', tool: 'batch', args: { steps: [] } }, held)).toMatchObject({ refusal: 'agent.badArguments' })
    expect(await handle({ id: '5', tool: 'batch', args: { steps: [{ tool: 'element.add', args: { name: 'x' } }], ifRevision: 4 } }, held))
      .toMatchObject({ refusal: 'agent.stale' })
  })

  it('lets a step use what an earlier one answered, by reference, resolved before it is built', async () => {
    const held = session()
    const out = parsed(await handle({ id: '1', tool: 'batch', args: { steps: [
      { tool: 'element.add', args: { name: 'Billing' } },
      { tool: 'connect', args: { sourceId: { $ref: 'steps[0].id' }, targetId: 'billing', label: 'invoices' } },
    ] } }, held)) as { steps: { id: string }[] }
    expect(out.steps[0].id).toBe('billing-2')
    expect(Object.values(held.model().relations)[0]).toMatchObject({ sourceId: 'billing-2', targetId: 'billing' })
  })

  it('refuses a reference to itself, to a later step, to no step or to a field not answered, and lands none of it', async () => {
    const held = session()
    const asking = (ref: string) => handle({ id: '1', tool: 'batch', args: { steps: [
      { tool: 'element.add', args: { name: 'CRM' } },
      { tool: 'element.update', args: { id: { $ref: ref }, name: 'Customers' } },
      { tool: 'element.add', args: { name: 'Later' } },
    ] } }, held)
    for (const ref of ['steps[1].id', 'steps[2].id', 'steps[9].id', 'steps[0].nothing', 'id']) {
      expect(await asking(ref), ref).toMatchObject({ ok: false, refusal: 'agent.badReference', detail: expect.stringMatching(/^steps\[1\]: /) })
    }
    expect(held.history()).toHaveLength(0)
  })

  it('answers a dry run with every step and what would change, and lands nothing', async () => {
    const held = session()
    const out = parsed(await handle({ id: '1', tool: 'batch', args: { dryRun: true, steps: [
      { tool: 'element.add', args: { name: 'CRM' } },
      { tool: 'element.update', args: { id: 'billing', name: 'Invoicing' } },
    ] } }, held)) as { dryRun: boolean; steps: { id: string }[]; changes: { kind: string; what: string; id: string }[]; revision: number }
    expect(out).toMatchObject({ dryRun: true, revision: 0, steps: [{ id: 'crm' }, {}] })
    expect(out.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'added', what: 'element', id: 'crm' }),
      expect.objectContaining({ kind: 'changed', what: 'element', id: 'billing', fields: ['name'] }),
    ]))
    expect(held.history()).toHaveLength(0)
    expect(held.model().elements.crm).toBeUndefined()
  })

  it('holds a step\'s own revision to the one the batch started from, rather than dropping it', async () => {
    const held = session()
    expect(await handle({ id: '1', tool: 'batch', args: { steps: [{ tool: 'element.add', args: { name: 'CRM', ifRevision: 3 } }] } }, held))
      .toMatchObject({ ok: false, refusal: 'agent.stale', detail: expect.stringMatching(/^steps\[0\]: /) })
    expect(await handle({ id: '2', tool: 'batch', args: { steps: [{ tool: 'element.add', args: { name: 'CRM', ifRevision: 0 } }] } }, held))
      .toMatchObject({ ok: true })
  })

  it('refuses more steps than a batch holds, and lands none of them', async () => {
    const held = session()
    const steps = Array.from({ length: 201 }, (_, at) => ({ tool: 'element.add', args: { name: `Thing ${at}` } }))
    expect(await handle({ id: '1', tool: 'batch', args: { steps } }, held))
      .toMatchObject({ ok: false, refusal: 'agent.tooManySteps', detail: '201 steps, the most is 200' })
    expect(held.history()).toHaveLength(0)
  })
})

describe('the four things only the renderer can do', () => {
  it('refuses them all without a canvas', async () => {
    for (const tool of ['diagram.render', 'diagram.tidy', 'diagram.route']) {
      expect(await handle({ id: '1', tool, args: {} }, session())).toMatchObject({ refusal: 'agent.noScreen', detail: 'no canvas' })
    }
    expect(await handle({ id: '1', tool: 'focus', args: { elementId: 'billing' } }, session()))
      .toMatchObject({ refusal: 'agent.noScreen' })
  })

  it('points at an element through the renderer, and refuses one that is not there', async () => {
    const { renderer, focused } = fakeRenderer()
    const held = session({ renderer })
    expect(parsed(await handle({ id: '1', tool: 'focus', args: { elementId: 'billing' } }, held)))
      .toEqual({ elementId: 'billing', name: 'Billing', focused: true })
    expect(focused).toEqual(['billing'])
    expect(await handle({ id: '2', tool: 'focus', args: { elementId: 'ghost' } }, held)).toMatchObject({ refusal: 'agent.unknownId' })
  })

  it('renders the board as an image block with the transform beside it', async () => {
    const { renderer, shown, captured } = fakeRenderer()
    const out = await handle({ id: '1', tool: 'diagram.render', args: {} }, session({ renderer }))
    expect(shown).toEqual(['l7'])
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.content[0]).toEqual({ type: 'image', data: 'AQID', mimeType: 'image/png' })
    const transform = JSON.parse((out.content[1] as { text: string }).text)
    // The whole landscape: the board, padded, within four megapixels.
    expect(transform).toMatchObject({ diagramId: 'l7', padding: 40, bounds: { x: 0, y: 0, width: 1680, height: 1040 } })
    expect(transform.width * transform.height).toBeLessThanOrEqual(4_000_000)
    expect(captured[0]).toMatchObject({ padding: 40, pixelRatio: transform.pixelRatio })
  })

  it('crops to the named elements, and refuses one that is not drawn', async () => {
    const { renderer, captured } = fakeRenderer()
    const held = session({ renderer })
    const out = await handle({ id: '1', tool: 'diagram.render', args: { elementIds: ['billing'] } }, held)
    expect(out.ok).toBe(true)
    // A 200x130 card with a 60 margin around it, at two pixels per flow pixel.
    expect(captured[0]).toMatchObject({ bounds: { x: -60, y: -60, width: 320, height: 250 }, pixelRatio: 2 })
    expect(await handle({ id: '2', tool: 'diagram.render', args: { elementIds: ['ghost'] } }, held))
      .toMatchObject({ refusal: 'agent.unknownId' })
  })

  it('crops to the board the screen draws, where that is not the board stored', async () => {
    // A board shown laid out to somebody who may only read it: stored with
    // every card at the origin, drawn with them where the reader's pass put them.
    const drawnAt = fromArrays({ ...host, diagrams: [laidOut({ id: 'l7', kind: 'layer7', name: 'L7', placements: [{ id: 'billing', x: 900, y: 600 }] })] })
    const { renderer, captured } = fakeRenderer({ drawn: (id) => (id === 'l7' ? drawnAt.diagrams.l7 : undefined) })
    const out = await handle({ id: '1', tool: 'diagram.render', args: { elementIds: ['billing'] } }, session({ renderer }))
    expect(out.ok).toBe(true)
    expect(captured[0]).toMatchObject({ bounds: { x: 840, y: 540, width: 320, height: 250 } })
  })

  it('crops to the board as it stands once it has settled, not as it was asked about', async () => {
    // A settling pass lands while `show` waits for the board.
    const held = session()
    const moved = laidOut({ id: 'l7', kind: 'layer7', name: 'L7', placements: [{ id: 'billing', x: 900, y: 600 }] })
    const { renderer, captured } = fakeRenderer({
      show: async () => { held.dispatch(placeOn('l7', placedNodes(moved))) },
    })
    const out = await handle({ id: '1', tool: 'diagram.render', args: { elementIds: ['billing'] } }, { ...held, renderer })
    expect(out.ok).toBe(true)
    expect(captured[0]).toMatchObject({ bounds: { x: 840, y: 540, width: 320, height: 250 } })
  })

  it('turns the renderer’s refusals into keys', async () => {
    const hidden = fakeRenderer({ capture: async () => { throw new RendererRefused('hidden') } })
    expect(await handle({ id: '1', tool: 'diagram.render', args: {} }, session({ renderer: hidden.renderer })))
      .toEqual({ ok: false, refusal: 'agent.windowHidden' })
    const busy = fakeRenderer({ tidy: async () => { throw new RendererRefused('busy') } })
    expect(await handle({ id: '1', tool: 'diagram.tidy', args: {} }, session({ renderer: busy.renderer })))
      .toEqual({ ok: false, refusal: 'agent.busy' })
    const large = fakeRenderer({ tidy: async () => { throw new LayoutRefused('tooLarge', { count: 900, limit: 400 }) } })
    expect(await handle({ id: '1', tool: 'diagram.tidy', args: {} }, session({ renderer: large.renderer })))
      .toEqual({ ok: false, refusal: 'agent.tooLarge', detail: '900 boxes, the cap is 400' })
    const cancelled = fakeRenderer({ route: async () => { throw new LayoutRefused('cancelled') } })
    expect(await handle({ id: '1', tool: 'diagram.route', args: {} }, session({ renderer: cancelled.renderer })))
      .toEqual({ ok: false, refusal: 'agent.cancelled' })
  })

  it('tidies and routes through the renderer and answers with the report afterwards', async () => {
    const tidy = vi.fn(async () => {})
    const route = vi.fn(async () => {})
    const { renderer, shown } = fakeRenderer({ tidy, route })
    const held = session({ renderer })
    expect(parsed(await handle({ id: '1', tool: 'diagram.tidy', args: {} }, held))).toMatchObject({ diagramId: 'l7' })
    expect(parsed(await handle({ id: '2', tool: 'diagram.route', args: {} }, held))).toMatchObject({ diagramId: 'l7' })
    expect(tidy).toHaveBeenCalledTimes(1)
    expect(route).toHaveBeenCalledTimes(1)
    expect(shown).toEqual(['l7', 'l7'])
  })

  it('refuses to tidy while the session is blocked, but still renders', async () => {
    const { renderer } = fakeRenderer()
    const held = session({ renderer, blocked: () => 'agent.conflict' })
    expect(await handle({ id: '1', tool: 'diagram.tidy', args: {} }, held)).toEqual({ ok: false, refusal: 'agent.conflict' })
    expect((await handle({ id: '2', tool: 'diagram.render', args: {} }, held)).ok).toBe(true)
  })
})

describe('resources', () => {
  it('lists the descriptions and the decisions, and reads them back as markdown', async () => {
    const held = session({ ancestorDecisions: () => [{ id: 'g-1', number: 1, title: 'One identity', status: 'accepted', date: '2026-01-01', body: 'Yes.', signers: [] }] })
    const listed = parsed(await handle({ id: '1', tool: RESOURCE_LIST, args: {} }, held)) as { resources: { uri: string }[] }
    // Under the scope's path since step 13 of ADR-0012: an address, not a position.
    expect(listed.resources.map((r) => r.uri)).toEqual([
      'lvarch://acme/landscape/element/billing/description', 'lvarch://acme/landscape/decision/g-1', 'lvarch://acme/landscape/decision/adr-1',
    ])
    expect(parsed(await handle({ id: '2', tool: RESOURCE_READ, args: { uri: 'lvarch://element/billing/description' } }, held)))
      .toEqual({ contents: [{ uri: 'lvarch://element/billing/description', mimeType: 'text/markdown', text: 'Sends the invoices.' }] })
    const decision = parsed(await handle({ id: '3', tool: RESOURCE_READ, args: { uri: 'lvarch://decision/adr-1' } }, held)) as { contents: { text: string }[] }
    expect(decision.contents[0].text).toBe('# Keep the ledger\n\n*ADR-0001 · proposed · 2026-09-01*\n\nBecause.')
    expect(await handle({ id: '4', tool: RESOURCE_READ, args: { uri: 'lvarch://decision/nope' } }, held)).toMatchObject({ refusal: 'agent.unknownId' })
    expect(await handle({ id: '5', tool: RESOURCE_READ, args: { uri: 'https://elsewhere' } }, held)).toMatchObject({ refusal: 'agent.unknownId' })
  })
})

describe('toBase64', () => {
  it('encodes like the standard does, padding included', () => {
    expect(toBase64(new Uint8Array([]))).toBe('')
    expect(toBase64(new Uint8Array([77]))).toBe('TQ==')
    expect(toBase64(new Uint8Array([77, 97]))).toBe('TWE=')
    expect(toBase64(new Uint8Array([77, 97, 110]))).toBe('TWFu')
    expect(toBase64(new TextEncoder().encode('any carnal pleasure'))).toBe('YW55IGNhcm5hbCBwbGVhc3VyZQ==')
  })
})

/**
 * A scope whose last view a person removed: the session still names the
 * view that went (so ⌘Z puts it back on screen), and the agent reads the
 * scope, is refused what needs a view in words, and can make one again.
 */
describe('a scope with no views', () => {
  const bare = () => {
    const held = session()
    held.dispatch({ type: 'diagram.delete', id: 'l7' })
    return held
  }

  it('reads the scope, with no views and its records whole', async () => {
    const held = bare()
    expect(held.model().order.diagrams).toEqual([])
    expect(parsed(await handle({ id: '1', tool: 'project.current', args: {} }, held))).toMatchObject({ name: 'Landscape', elements: 1 })
    const listed = parsed(await handle({ id: '2', tool: 'diagrams.list', args: {} }, held))
    expect(JSON.stringify(listed)).not.toContain('"l7"')
    expect((await handle({ id: '3', tool: 'elements.list', args: {} }, held)).ok).toBe(true)
    expect((await handle({ id: '4', tool: 'decisions.list', args: {} }, held)).ok).toBe(true)
  })

  it('refuses what needs a view as a refusal, never a failure', async () => {
    const out = await handle({ id: '1', tool: 'diagram.inspect', args: {} }, bare())
    expect(out.ok).toBe(false)
  })

  it('makes a view again, and the person’s undo of the removal is a step like any other', async () => {
    const held = bare()
    const made = await handle({ id: '1', tool: 'diagram.create', args: { kind: 'layer7', name: 'Again' } }, held)
    expect(made.ok).toBe(true)
    expect(held.model().order.diagrams).toHaveLength(1)
    held.undo()
    held.undo()
    expect(held.model().order.diagrams).toEqual(['l7'])
  })
})
