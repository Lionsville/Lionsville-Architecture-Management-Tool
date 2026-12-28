// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * One request in, one answer out: the handler the shell binds to the seam.
 *
 * It takes the session as a *narrow* view — what it needs and nothing wider,
 * the way every consumer in this codebase declares its interface — so that it
 * is tested in node over the real reducer with no window, the arrangement
 * `editor/testing/editorHost` uses for the editor. The four things only the
 * renderer can do arrive through {@link RendererView}, a plain object in a
 * test and the editor's handle in the app.
 *
 * Everything about a call may say no, and every no is a key from
 * `tools.ts`: a tool nobody registered, arguments that do not fit, a session
 * that is waiting on a person, a window that cannot draw. The reducer's own
 * refusals pass through.
 */
import { agentRun } from './agentRun'
import type { AgentSessionOf } from './agentRun'
import { listReferences } from './references'
import { listBlocks, listPrinciples, listTopics, readEvaluation, readPrinciple, suggestPrinciplesFor } from './records'
import type { OpenRecords } from './records'
import { listChanges } from './changes'
import type { ChangesOf } from './changes'
import type { StringKey } from '../i18n/strings'
import type { UnkeptPart } from '../platform/sourceProvider'
import type { StepSummary } from '../model/activity'
import { nodeFigure } from '../model/kinds'
import type { Adr } from '../model/adr'
import type { Command } from '../model/commands'
import { transaction } from '../model/commands'
import { MAX_IMAGE_BYTES, readImageFile } from '../model/documentImage'
import type { HostModel } from '../model/hostModel'
import type { IdPolicy, MakeId } from '../model/keys'
import { idPolicy } from '../model/keys'
import type { Diagram, Model } from '../model/normalised'
import { decisionsOf, fromArrays, toArrays, transitionList, placedOn } from '../model/normalised'
import { transitionLabel } from '../model/transition'
import type { DesignElement, DocumentImage, ElementId } from '../model/types'
import { ShellError } from '../platform/errors'
import { documentsUsing } from '../documentation/images'
import { imageReference } from '../model/imageName'
import type { ImageEntry } from '../model/imageName'
import type { NamedDocument } from '../documentation/images'
import { expandRect, isLaidOutKind, placementRect, unionRects } from '../model/placement'
import { apply } from '../model/reducer'
import type { Rect } from '../model/types'
import { canvasRect } from '../model/zones'
import { isLayoutRefusal } from '../layout/layoutRefusal'
import type { Translate } from '../i18n/strings'
import { formatAdrNumber } from '../decisions/adr'
import { answer } from './answer'
import { landAcross, mergesAcross } from './merge'
import { moveObservation } from './move'
import { isUnitRemoval, unitRemoval } from './write/removeUnit'
import type { ChangeAcross } from './merge'
import { tidySheet } from './write/poster'
import { withDetail } from './write/shared'
import type { Prepared } from './write/shared'
import { scopeTypesToFollow } from './scopeTypes'
import type { ScopeTypeFollowed } from './scopeTypes'
import type { MergeKind } from '../observations/merge'
import type { ReadTool, ReadView } from './answer'
import { currentApp, endSession, listViews, openApp, startSession, untilStopped } from './shell'
import { answerPeople, isPeopleTool } from './people'
import { answerTree, isTreeTool } from './scopeTree'
import type { ShellView } from './shell'
import { drives } from './drives'
import { commandFor, isCommandTool } from './commandFor'
import type { WriteView } from './commandFor'
import { boundsOf, inspect } from './inspect'
import { inspectSheet } from './inspectSheet'
import { inspectMap } from './inspectMap'
import { inspectTechnology, sharedElsewhereOf } from './inspectTechnology'
import { inspectChart, inspectConway } from './inspectUnits'
import { isRendererRefusal, toBase64 } from './renderer'
import type { RendererView } from './renderer'
import type { AgentAnswer, AgentRefusal, AgentRequest, ToolName } from './tools'
import { RESOURCE_LIST, RESOURCE_READ, checkArguments, isToolName, json, refused, toolSpec } from './tools'
import { listChecks, listRegister, listScopes, listTechnology, notOpen, scopeAsked, withoutScope } from './tree'
import { answerOperating, isOperatingRead } from './operatingModel'
import { ASSIGNMENTS_LIST, listAssignments } from './assignments'
import { listReportingLines, REPORTING_LINES_LIST } from './reportingLines'
import type { Person } from '../people/person'
import type { RecorderSource } from '../model/observation'
import type { PersonId } from '../model/person'
import { agentRegister, answerWithNames, answerWithRecorders, mayNamePeople } from './persons'
import type { AgentRegister } from './persons'
import type { OpenDocument } from './assignments'
import type { OperatingRead } from './operatingModel'
import type { TreeView } from './tree'
import { paged, pagingOf } from './paging'
import { readRules } from './rules'
import { MOST_STEPS, resolved } from './batchSteps'
import { diffModels } from '../model/diff'

/** What the handler needs from the live session. Every one of these is on `ModelSession`. */
export type SessionView = {
  /** The model as a command is built against. */
  indexed(): Model
  /** The same model as the file has it, cached by the session. */
  current(): HostModel
  activeDiagramId(): string
  /** Where this scope is in the tree (ADR-0012 §1); the empty string is the root. */
  scopePath(): string
  /** The records of the scope above this one, which are not on this model. */
  ancestorDecisions(): readonly Adr[]
  /** A record's changes from the source's history (ADR-0038, amended §11); absent where it keeps none. */
  changesOf?: ChangesOf
  /**
   * Why nothing may change right now, or nothing: the person is resolving a
   * conflict, or the project is read-only. A read still answers.
   */
  blocked(): Extract<AgentRefusal, 'agent.conflict' | 'agent.readOnly'> | undefined
  /**
   * This host has no screen (ADR-0048): a see-tier tool is refused, but for what
   * a tool marked {@link ToolSpec.onASheet} does on a sheet. Absent on a desktop.
   */
  noScreen?: boolean
  /**
   * The one way in (ADR-0002): apply a command at the session, so it is one
   * undo step and one Activity line. Answers with nothing when the reducer
   * refused, which the handler has already asked about itself.
   */
  dispatch(command: Command, options?: { activeDiagramId?: string }): HostModel | undefined
  /** Where a new element's or connection's id comes from. The session's, so nothing collides. */
  ids: IdPolicy
  /** Where a diagram's or a decision's id comes from. */
  makeId: MakeId
  /** Today as `yyyy-mm-dd`, for a decision's date. */
  today(): string
  translate: Translate
  /** What a container view is called, after its application. */
  containerName(applicationName: string): string
  /** What a technology view is called, after its platform (ADR-0013). */
  /**
   * See {@link WriteView.ownedElsewhere} (ADR-0012 §10): does another scope
   * answer for the fields a patch touches? Absent where there is no tree to
   * ask, and then nothing is refused on this ground.
   */
  ownedElsewhere?(id: ElementId, patch: Partial<DesignElement>): { owner?: string } | undefined
  /** See {@link WriteView.standInFor} (ADR-0020): the stand-in this scope would keep of another scope's technology. */
  standInFor?(id: ElementId): DesignElement | undefined
  /**
   * The people register as the shell last read it (ADR-0036): who an
   * assignment may name. Absent where there is none.
   */
  people?(): readonly Person[] | undefined
  /** The person the agent acts for, as the register says *you* (ADR-0037 §8). Absent where nobody is said. */
  me?(): PersonId | undefined
  /**
   * The account using the app, where the source has accounts (ADR-0038,
   * amended §10): who an observation the agent records is recorded by, and
   * whose are *mine*. Absent on a source with no accounts.
   */
  account?(): { readonly id: string; readonly name: string } | undefined
  /**
   * What the source says of an account a record names (`SourcePeople.recorder`;
   * ADR-0036 §10, amended 7 November 2026): who an answer says recorded it. Absent
   * on a source with no accounts, and the record's own word stands.
   */
  recorder?: RecorderSource
  /**
   * Whether that person may remove other people's comments in the scope the
   * call writes (ADR-0037 §5): what a source with accounts says, as
   * `ProviderParts.comments.mayModerate` says it to the screens. Absent,
   * whoever may write the scope may, which is every core source; where it
   * answers no, `comment.remove` of somebody else's comment is refused
   * `agent.mayNotModerate` by the tool, before anything reaches a door.
   */
  mayModerate?(): boolean
  /**
   * What the source this scope is kept in cannot keep yet, a part at a time
   * (`platform/sourceProvider.ts`'s `SourceCannotKeep`, as the screens are
   * told it): the source's sentence, said in English, or nothing. Absent, or
   * answering nothing, every part is kept, which is every core source; where
   * it answers, a call that names the part is refused `agent.notKeptHere`
   * with that sentence, before anything is written.
   */
  unkept?: ((part: UnkeptPart) => string | undefined) | undefined
  /** The canvas, where there is one. Absent in a test with no window, and every see-tool then refuses. */
  renderer?: RendererView
  /**
   * The tree (ADR-0012 §2), for the three reads that are about every scope,
   * for `scope` on every other tool, and for who answers for an id. Absent in
   * a test with no index; the tree-wide reads then answer over nothing and a
   * `scope` that is not the open one is unknown.
   */
  tree?: TreeView
  /**
   * A counter that moves with every change to the model — a step, an undo, a
   * project adopted — so a caller can say which state it decided against.
   */
  revision(): number
  /** The steps of this session, oldest first: what the Activity list shows. */
  history(): readonly HistoryEntry[]
  /** ⌘Z. The handler has already checked whose step is on top. */
  undo(): void
  /**
   * A driving session's steps at the top of the stack, undone as one step
   * (`agent/agentRun.ts`). Answers whether it landed. Absent where nothing
   * here keeps a stack to take a run off.
   */
  undoRun?(of: AgentSessionOf): boolean
  /**
   * The pictures the documents may show: the scope's library, an entry per
   * picture named as the documents name it (ADR-0009, ADR-0031 §3). Shell
   * state, not a step.
   */
  images(): readonly ImageEntry[]
  /**
   * Absent where there is nowhere to keep one: a build with no window keeps no
   * pictures, and `image.upload` then answers `agent.noScreen` rather than
   * accepting bytes it would drop. The documents still say what they show, and
   * `images.list` still lists whatever {@link SessionView.images} has.
   */
  addImage?(image: DocumentImage): Promise<void> | void
  /** Write the project now. Rejects when the store refuses. */
  save(): Promise<void>
  /**
   * Change several scopes as one step on each, all or none (ADR-0035 §5):
   * how a merge that writes a scope other than this one lands. Absent where
   * the host writes only the scope open, and such a merge is then refused
   * `agent.scopeNotOpen`.
   */
  changeAcross?: ChangeAcross
  /**
   * Land one list of commands per scope as one change, all or none (3.6.2):
   * every other scope's as that scope's step, then the open scope's through
   * this session, with a barrier where another scope was written. How a unit
   * removed takes what other scopes keep of it. Absent where the host writes
   * only the scope open, and such a removal is then refused
   * `agent.scopeNotOpen`.
   */
  landSteps?: LandSteps
  /**
   * Give scopes their type from the operating model, each in its own header
   * (ADR-0036, amended 17 October 2026): the scopes a unit was just linked
   * to, by path, each with the unit type it follows. Answers the paths
   * written; one the person may only read, or that is gone, is left out and
   * the answer says so. Absent where the host writes only the scope open,
   * and the types are then named and not set.
   */
  followScopeTypes?: FollowScopeTypes
  /**
   * This session is a trial of a script (ADR-0051, `code/trialSession.ts`):
   * a copy of one scope, whose changes land later as that scope's one step.
   * What would also write another scope — a merge across the tree, a unit
   * removed with what other scopes keep of it, a unit linked to domains whose
   * types follow — cannot be tried on it, and is refused `agent.notInScript`
   * rather than landed in part.
   */
  inScript?: true
  /**
   * The ids spoken for beyond this scope's own records, where the host knows
   * of any: every id a tree's other scopes hold. What a trial keeps its new
   * ids clear of, as the session's own policy does.
   */
  takenIds?(): Iterable<string>
}

/** The scopes' types to follow, by path, and the paths that were written. */
export type FollowScopeTypes = (follow: ReadonlyMap<string, string>) => Promise<readonly string[]>

/** Where a change across scopes went: the scopes written, or why nothing was. */
export type LandedSteps = { ok: true; changed: readonly string[]; unsaved?: true } | { ok: false; reason: string; scope?: string }
export type LandSteps = (steps: ReadonlyMap<string, readonly Command[]>) => Promise<LandedSteps>

/** One step as the handler reads it: enough to name it, date it and say whose it was. */
export type HistoryEntry = {
  readonly at: number
  /**
   * Whose step it was, when it was not the person at the keyboard: this
   * agent's, or another author's, arriving from elsewhere.
   */
  readonly origin?: 'agent' | 'remote'
  /** The author of a step another author made, where one is known. */
  readonly by?: string
  /**
   * What that author made it with, where the step said: a client, never a
   * person. Answered as a field of its own for the reason `by` is not an enum —
   * an agent reading the log can tell one author's two clients apart, and
   * cannot invent the answer from a name.
   */
  readonly via?: string
  readonly summary: StepSummary
  readonly commands: readonly Command[]
  /**
   * ⌘Z stops here, and this key says why (ADR-0012 §10) — a step that wrote
   * two scopes, of which only one write is on this stack. The agent gets the
   * same answer the person does, for the same reason.
   */
  readonly barrier?: StringKey
}

const RESOURCE_SCHEME = 'lvarch://'

/**
 * How many image pixels a render may hand over unless asked otherwise. Four
 * megapixels is a 2000x2000 picture: plenty for a model to read a crop, and
 * an order of magnitude under what the export makes for paper.
 */
const DEFAULT_MAX_PIXELS = 4_000_000
/** Around a crop, in flow pixels, so a box at the edge is not cut off. */
const RENDER_PADDING = 40
/** Around the named elements, so their neighbours are in the picture too. */
const CROP_MARGIN = 60

/**
 * One request, answered. `session` is the open scope's, or nothing while a
 * home is up; `shell` is the app around it (ADR-0019), absent in a test that
 * has no screen. A call that drives — moves the app or changes the model —
 * passes the driving session first: refused while the person's Stop stands,
 * counted otherwise, and answered `agent.stopped` mid-flight if Stop is
 * pressed while it runs.
 */
export async function handle(request: AgentRequest, session: SessionView | undefined, shell?: ShellView): Promise<AgentAnswer> {
  // The vocabulary's own rules are the same wherever they are asked, with or without a scope open.
  if (request.tool === 'rules.read') return readRules(request.args)
  // A list read answers its whole list, and is cut into a page here (`paging.ts`).
  const paging = pagingOf(request)
  if (paging && !('tool' in paging)) return paging
  if (!paging) return withNames(await handled(request, session, shell), session, shell)
  return withNames(paged(await handled({ ...request, args: paging.args }, session, shell), paging), session, shell)
}

async function handled(request: AgentRequest, session: SessionView | undefined, shell: ShellView | undefined): Promise<AgentAnswer> {
  if (!shell || !isToolName(request.tool) || !drives(request.tool)) return answerRequest(request, session, shell)
  // A call tried on a copy changes nothing and moves nothing, so it starts no session and puts up no banner:
  // the run that lands it is what drives (ADR-0051).
  if (session?.inScript) return answerRequest(request, session, shell)
  // A write with nothing open goes nowhere and is refused below; it should
  // not put a banner up on the way. Only moving the app drives from a home —
  // and the register's writes, which are the organisation's and work with
  // nothing open: a person added, someone marked as left and their
  // assignments ended across the tree — and the tree's own, a scope made,
  // described, moved or removed (ADR-0040 §1).
  if (!session && toolSpec(request.tool).tier !== 'drive' && !isPeopleTool(request.tool) && !isTreeTool(request.tool)) {
    return answerRequest(request, session, shell)
  }
  const gate = shell.driving.admit(request.tool, shell.client())
  if (gate) return refused(gate)
  return untilStopped(shell, answerRequest(request, session, shell))
}

/**
 * The register as the agent may read it (ADR-0036 §13): the shell's, read
 * fresh with the organisation's policy, or the session's last read where the
 * host lends no other — names, then, as the policy's default is.
 */
async function registerFor(session: SessionView | undefined, shell: ShellView | undefined): Promise<AgentRegister | undefined> {
  if (shell?.people) {
    const { people, policy } = await shell.people.read()
    return agentRegister(people, policy)
  }
  const people = session?.people?.()
  return people ? agentRegister(people, undefined) : undefined
}

/**
 * Every person an answer names by id, said by name or pseudonym (`persons.ts`); the register read only when one is there.
 * Exported for what answers beside this handler and must say a person the same way (`code/`).
 */
export async function withNames(said: AgentAnswer, session: SessionView | undefined, shell: ShellView | undefined): Promise<AgentAnswer> {
  if (!mayNamePeople(said)) return said
  const register = await registerFor(session, shell)
  // Who recorded it first: an account leaves no answer, with a register to read or without one.
  const recorded = answerWithRecorders(said, register, session?.recorder ?? shell?.people?.recorder)
  return register ? answerWithNames(recorded, register.words, register.withhold, register.apart) : recorded
}

/** The two reads that ask the register whatever their arguments: a search for a name, and the export's tables. */
const ASKS_THE_REGISTER: readonly string[] = ['search', 'project.export']

/** Whether a call asks for what is mine, the one list that needs the register only then: the names and merges it follows. */
function asksForMine({ tool, args }: Pick<AgentRequest, 'tool' | 'args'>): boolean {
  return tool === 'observations.list' && (args as { recordedBy?: unknown } | undefined)?.recordedBy === 'me'
}

/** The register, for a call that asks it before it answers; nothing for every other. */
function registerAsked(request: AgentRequest, session: SessionView | undefined, shell: ShellView | undefined): Promise<AgentRegister | undefined> {
  return ASKS_THE_REGISTER.includes(request.tool) || asksForMine(request) ? registerFor(session, shell) : Promise.resolve(undefined)
}

async function answerRequest(request: AgentRequest, session: SessionView | undefined, shell: ShellView | undefined): Promise<AgentAnswer> {
  if (!session) return withoutSession(request, shell)
  const register = await registerAsked(request, session, shell)
  const view = {
    model: session.indexed(),
    current: session.current,
    activeDiagramId: session.activeDiagramId(),
    scopePath: session.scopePath(),
    ancestorDecisions: session.ancestorDecisions(),
    tree: session.tree,
    register,
    ...whoOf(session),
  }
  if (request.tool === RESOURCE_LIST) return listResources(view.model, view.ancestorDecisions, view.scopePath)
  if (request.tool === RESOURCE_READ) return readResource(view, request.args, session.tree)

  if (!isToolName(request.tool)) return refused('agent.unknownTool', request.tool)
  const spec = toolSpec(request.tool)

  // The app itself (ADR-0019): where it is, what there is to open, and
  // moving it. Before the scope logic, because `app.open`'s scope is where
  // to go and `views.list`'s is a filter over the tree.
  const about = aboutTheApp(request, session, shell)
  if (about) return about

  // The reads about the tree rather than about a document (ADR-0012 §2,
  // §9), and the organisation's operating model (ADR-0036).
  const wide = treeWide(request, session.tree, session, shell)
  if (wide) return wide

  // `scope` on every tool: another scope's document, read as it stands on
  // disk — or, for anything that needs a session, a refusal with a key.
  const asked = scopeAsked(request.args)
  // A record's changes are read from the history, wherever it is kept.
  if (request.tool === 'changes.list') return listChanges(request.args, session)
  if (asked !== undefined && asked !== view.scopePath) {
    if (spec.tier !== 'read' || SESSION_BOUND.includes(request.tool)) return notOpen(asked)
    return readElsewhere(request.tool as ReadTool, request.args, asked, session.tree, register, whoOf(session))
  }
  if (spec.tier === 'read') return readHere(request, view, session)

  const wrong = checkArguments(spec.inputSchema, request.args)
  if (wrong) return refused('agent.badArguments', wrong)
  const args = (request.args ?? {}) as Record<string, unknown>

  const noScreen = wantsAScreen(request.tool, args, session)
  if (noScreen) return noScreen

  // The report changes nothing, so it is answered like a read: while the
  // session is blocked, and without a command.
  if (request.tool === 'diagram.inspect') return inspectDiagram(view.model, view.activeDiagramId, args, session)

  // Looking and pointing change nothing either.
  if (request.tool === 'diagram.render' || request.tool === 'focus') return looking(request.tool, args, session, shell)

  const blocked = session.blocked()
  if (blocked) return refused(blocked)

  // The revision a caller decided against, when it said: a project that has
  // moved on since is refused before anything is built.
  if (typeof args.ifRevision === 'number' && args.ifRevision !== session.revision()) {
    return refused('agent.stale', `the project is at revision ${session.revision()}, not ${args.ifRevision}`)
  }

  if (request.tool === 'diagram.tidy' || request.tool === 'diagram.route') {
    return seeing(request.tool, args, session)
  }
  const own = answeredBySession(request.tool, args, session, shell)
  if (own) return own

  // A merge that writes other scopes, where the host writes several as one
  // (ADR-0035 §5); one that writes only this scope is a command like any other.
  const across = acrossScopes(request.tool, args, session)
  if (across) return withRevision(await across, session)

  const prepared = commandFor(request.tool, withoutGuard(request.args), writeView(session, clientOf(shell)))
  if ('ok' in prepared) return prepared

  // Asked of the reducer first, so a refusal comes back with its reason: the
  // session shows one to the person and answers with nothing, and an agent
  // needs the key. Applying twice is cheap; a command touches the path it
  // names and copies nothing else.
  return landCommand(request.tool, prepared, view.model, session)
}

/**
 * A write that lands over several scopes as one change, where the host
 * writes several: a merge across the tree (ADR-0035 §5), a unit removed with
 * what other scopes keep of it (3.6.2), and an observation moved (ADR-0038
 * §4), which is refused here where the host cannot. Nothing for any other write.
 */
function acrossScopes(tool: ToolName, args: Record<string, unknown>, session: SessionView): Promise<AgentAnswer> | undefined {
  if (tool === 'element.remove') return removeUnitAcross(args, session)
  // A trial is one scope: a merge that writes another is not tried in part (ADR-0051).
  if (session.inScript && mergesAcross(MERGE_KIND[tool], withoutGuard(args) as Record<string, unknown>, writeView(session), session.today())) {
    return Promise.resolve(refused('agent.notInScript', `${tool} here also writes another scope, and a script tries one scope at a time: use the plain tool, or call`))
  }
  // Two scopes, always (ADR-0038 §4): landed by the host, or refused here where it cannot.
  if (tool === 'observation.move') {
    return Promise.resolve(moveObservation(withoutGuard(args) as Record<string, unknown>, writeView(session), session.today(), session.changeAcross))
  }
  return landAcross(MERGE_KIND[tool], withoutGuard(args) as Record<string, unknown>, writeView(session), session.today(), session.changeAcross)
}

/**
 * `element.remove` on a unit whose removal writes other scopes too, landed
 * by the host as one change; nothing where it writes only this scope, or the
 * host lands nothing across, and the command path then answers.
 */
function removeUnitAcross(args: Record<string, unknown>, session: SessionView): Promise<AgentAnswer> | undefined {
  if (!session.landSteps && !session.inScript) return undefined
  const worked = unitRemoval(withoutGuard(args) as Record<string, unknown>, writeView(session))
  if (!worked || !isUnitRemoval(worked) || worked.others.size === 0) return undefined
  // A trial lands one scope: the command path would remove the unit here and leave what the other scopes keep of it (ADR-0051).
  if (!session.landSteps) {
    return Promise.resolve(refused('agent.notInScript',
      `removing this unit also writes ${[...worked.others.keys()].map((scope) => scope || 'the organisation').join(', ')}, and a script tries one scope at a time: use the plain tool, or call`))
  }
  const trial = apply(session.indexed(), worked.open)
  if (!trial.ok) return Promise.resolve(refused(trial.reason))
  const steps = new Map(worked.others)
  steps.set(session.scopePath(), [worked.open])
  return session.landSteps(steps).then((landed) => (landed.ok
    ? json({ ...worked.answer, ...(landed.unsaved ? { unsaved: true } : {}) })
    : refused(landed.reason === 'shell.scopeReadOnly' || landed.reason === 'readOnly' ? 'agent.readOnly' : 'agent.conflict',
      `${landed.reason}${landed.scope !== undefined ? ` in ${landed.scope || 'the organisation'}` : ''}: nothing was removed`)))
}

/**
 * One command landed on the session: asked of the reducer first, so a
 * refusal comes back with its reason — the session shows one to the person
 * and answers with nothing, and an agent needs the key; applying twice is
 * cheap, a command touches the path it names and copies nothing else. A unit
 * linked to domains then gives each its type, in that scope's own header
 * (ADR-0036, amended 17 October 2026), and the answer says so.
 */
async function landCommand(tool: ToolName, prepared: Prepared, model: Model, session: SessionView): Promise<AgentAnswer> {
  const trial = apply(model, prepared.command)
  if (!trial.ok) return refused(trial.reason)
  const notTried = followsInScript(tool, prepared.command, session)
  if (notTried) return notTried
  session.dispatch(prepared.command, prepared.activeDiagramId ? { activeDiagramId: prepared.activeDiagramId } : undefined)
  const followed = await followTypesOf(tool, prepared.command, session)
  return withRevision(followed ? withFollowed(prepared.answer, followed) : prepared.answer, session)
}

/**
 * A unit linked to domains whose types would follow it, in a trial of a
 * script (ADR-0051): each type is written in its own scope's header, which a
 * trial of one scope cannot try, so the link is refused whole rather than
 * landed with the types left unset. Nothing for any other write.
 */
function followsInScript(tool: ToolName, command: Command, session: SessionView): AgentAnswer | undefined {
  if (!session.inScript || (tool !== 'element.add' && tool !== 'element.update')) return undefined
  const unit = unitLinked(command, session)
  if (!unit || scopeTypesToFollow(session.tree, unit, unit.scopes, session.today()).size === 0) return undefined
  return refused('agent.notInScript', 'linking this unit to domains gives each its type, which is written in that scope, and a script tries one scope at a time: use the plain tool, or call')
}

/**
 * The scopes a unit's `element.add` or `element.update` just linked it to
 * (`scopes` on the command), each given the unit's type where the host
 * writes other scopes' headers; nothing for any other write, or where the
 * unit has no type or nothing follows. Said in the answer either way, so an
 * agent on a host that writes only the scope open knows what was not set.
 */
async function followTypesOf(tool: ToolName, command: Command, session: SessionView): Promise<readonly ScopeTypeFollowed[] | undefined> {
  if (tool !== 'element.add' && tool !== 'element.update') return undefined
  const unit = unitLinked(command, session)
  if (!unit) return undefined
  const follow = scopeTypesToFollow(session.tree, unit, unit.scopes, session.today())
  if (follow.size === 0) return undefined
  const written = session.followScopeTypes
    ? new Set(await session.followScopeTypes(new Map([...follow].map(([scope, one]) => [scope, one.unitTypeId]))))
    : new Set<string>()
  return [...follow.values()].map((one) => ({ ...one, set: written.has(one.scope) }))
}

/** The unit a command links to domains, with the domains as it leaves them; nothing for any other command. */
function unitLinked(command: Command, session: SessionView): { id: string; unitTypeId?: string | undefined; scopes: readonly string[] } | undefined {
  const inner = command.type === 'transaction' ? command.commands[0] : command
  if (!inner) return undefined
  if (inner.type === 'element.create') {
    const { element } = inner
    return element.kind === 'actor' && element.unitTypeId && element.scopes?.length ? { id: element.id, unitTypeId: element.unitTypeId, scopes: element.scopes } : undefined
  }
  if (inner.type !== 'element.update' || !Array.isArray(inner.patch.scopes)) return undefined
  const held = session.indexed().elements[inner.id]
  if (!held || held.kind !== 'actor') return undefined
  const unitTypeId = inner.patch.unitTypeId ?? held.unitTypeId
  return unitTypeId ? { id: inner.id, unitTypeId, scopes: inner.patch.scopes } : undefined
}

/** The answer with what the scopes' types did beside it. */
function withFollowed(held: AgentAnswer, followed: readonly ScopeTypeFollowed[]): AgentAnswer {
  if (!held.ok || held.content.length !== 1 || held.content[0].type !== 'text') return held
  try {
    const parsed = JSON.parse(held.content[0].text) as Record<string, unknown>
    const unset = followed.filter((one) => !one.set)
    return json({
      ...parsed, scopeTypes: followed,
      ...(unset.length ? { hint: `${unset.map((one) => one.scope).join(', ')}: the type was not set here; Served by on the scope's home, or its settings, sets it` } : {}),
    })
  } catch {
    return held
  }
}

/** The write tools the session answers itself, rather than as one command; nothing for any other tool. */
function answeredBySession(
  tool: ToolName, args: Record<string, unknown>, session: SessionView, shell?: ShellView,
): Promise<AgentAnswer> | AgentAnswer | undefined {
  switch (tool) {
    case 'image.upload': return uploadImage(args, session)
    case 'undo': return args.session === true ? undoSession(session, shell) : undoSteps(args, session)
    case 'project.save': return saveProject(session)
    case 'batch': return batch(args, session)
    default: return undefined
  }
}

/** The tools that merge, by the kind of record they merge; a tool that does not merge lands nothing across. */
const MERGE_KIND: Partial<Record<ToolName, MergeKind>> = { 'observation.merge': 'observation', 'cause.merge': 'cause' }

/**
 * The tools that are about the app rather than a document (ADR-0019), with
 * or without a session. Nothing, for any other tool.
 */
function aboutTheApp(
  request: AgentRequest, session: SessionView | undefined, shell: ShellView | undefined,
): Promise<AgentAnswer> | AgentAnswer | undefined {
  if (!isToolName(request.tool)) return undefined
  const wrongFirst = (then: () => Promise<AgentAnswer> | AgentAnswer) => {
    const wrong = checkArguments(toolSpec(request.tool as ToolName).inputSchema, request.args)
    return wrong ? refused('agent.badArguments', wrong) : then()
  }
  // The people register is the organisation's, not a scope's: answered with or without one open (ADR-0036 §13).
  if (isPeopleTool(request.tool)) {
    const tool = request.tool
    return wrongFirst(() => answerPeople(tool, request.args, shell?.people))
  }
  // So is the tree of scopes: each change its scope's own step through the host (ADR-0040 §1).
  if (isTreeTool(request.tool)) {
    const tool = request.tool
    return wrongFirst(() => answerTree(tool, request.args, shell?.scopes, shell?.tree ?? session?.tree))
  }
  switch (request.tool) {
    case 'app.current': return wrongFirst(() => currentApp(session, shell))
    case 'views.list': return wrongFirst(() => listViews(request.args, session, shell?.tree ?? session?.tree))
    case 'app.open': return wrongFirst(() => openApp(request.args, session, shell))
    case 'session.start': return wrongFirst(() => startSession(request.args, session, shell))
    case 'session.end': return wrongFirst(() => endSession(shell))
    default: return undefined
  }
}

/**
 * Nothing is open: a home is on screen (ADR-0019). The tree still answers,
 * a read with `scope` set is answered from that scope's document, the app
 * can be asked where it is and moved — and everything that needs a session
 * is refused with `agent.noProject`, whose sentence now says what to do.
 */
async function withoutSession(request: AgentRequest, shell: ShellView | undefined): Promise<AgentAnswer> {
  const tree = shell?.tree
  if (request.tool === RESOURCE_LIST) return json({ resources: [] })
  if (request.tool === RESOURCE_READ) return readResource(undefined, request.args, tree)
  if (!isToolName(request.tool)) return refused('agent.unknownTool', request.tool)
  const about = aboutTheApp(request, undefined, shell)
  if (about) return about
  const wide = treeWide(request, tree, undefined, shell)
  if (wide) return wide
  const asked = scopeAsked(request.args)
  const spec = toolSpec(request.tool)
  if (asked !== undefined && spec.tier === 'read' && !SESSION_BOUND.includes(request.tool)) {
    return readElsewhere(request.tool as ReadTool, request.args, asked, tree, await registerAsked(request, undefined, shell))
  }
  return refused('agent.noProject')
}

/**
 * The reads that are not about the scope open: four about the whole tree,
 * answered from the index the shell holds and never from a load, and the
 * three of the operating model, which is kept at the organisation (ADR-0036)
 * — from the session where the organisation is open, so what was just
 * changed is what is read, and from its document as it is kept otherwise.
 */
function treeWide(
  request: AgentRequest, tree: TreeView | undefined, session: SessionView | undefined, shell: ShellView | undefined,
): Promise<AgentAnswer> | AgentAnswer | undefined {
  switch (request.tool) {
    case 'scopes.list': return listScopes(tree, session?.scopePath())
    case 'register.list': return listRegister(tree, request.args)
    case 'technology.list': return listTechnology(tree, request.args)
    case 'checks.list': return listChecks(tree, request.args)
    // The 3.8.0 records, off the index (ADR-0041, ADR-0042, ADR-0043).
    case 'principles.list': return listPrinciples(tree, request.args, openRecords(session))
    case 'principle.read': return readPrinciple(tree, request.args, openRecords(session))
    case 'principles.suggest': return suggestPrinciplesFor(tree, request.args, openRecords(session))
    case 'topics.list': return listTopics(tree, request.args)
    case 'blocks.list': return listBlocks(tree, request.args)
    case 'evaluation.read': return readEvaluation(tree, request.args, session ? { path: session.scopePath(), current: session.current() } : undefined)
    // What a document may refer to: the open scope's, or the scope named (ADR-0043 §9).
    case 'references.list': return listReferences(request.args, tree, openDocument(session), session?.translate ?? shell?.translate)
    // Who holds which role, across the tree and the open scope as it is now (ADR-0036 §4).
    case ASSIGNMENTS_LIST: return listAssignments(request.args, tree, openDocument(session), shell?.people)
    // Where each role in each unit reports, and what the lines contradict (ADR-0039 §8).
    case REPORTING_LINES_LIST: return listReportingLines(request.args, tree, openDocument(session), shell?.people)
    default: return isOperatingRead(request.tool) ? readOperating(request.tool, request.args, tree, session) : undefined
  }
}

/**
 * The functions this scope defines that a scope below holds a stand-in of —
 * taken up (ADR-0040 §6) — off the tree's index, so `diagram.inspect`'s band
 * reads what the page's does.
 */
function takenUpBelow(model: Model, session: SessionView): ReadonlySet<ElementId> {
  const here = session.scopePath()
  const below = (path: string) => path !== here && (here === '' || path.startsWith(`${here}/`))
  const taken = new Set<ElementId>()
  for (const element of Object.values(model.elements)) {
    if (element.kind !== 'function' || element.ref !== undefined) continue
    if (session.tree?.lookup(element.id)?.drawnIn.some(below)) taken.add(element.id)
  }
  return taken
}

/**
 * `diagram.inspect`: a layout report on a board, and on a laid-out view —
 * which has no geometry to report on — the page it draws instead.
 */
function inspectDiagram(model: Model, activeDiagramId: string, args: Record<string, unknown>, session: SessionView): AgentAnswer {
  const diagram = diagramOf(model, args, activeDiagramId)
  if (!diagram) return refused('agent.unknownId', `diagram ${String(args.diagramId)}`)
  const limit = args.limit as number | undefined
  switch (diagram.kind) {
    case 'sheet': return json(inspectSheet(model, diagram, limit, takenUpBelow(model, session)))
    case 'map': return json(inspectMap(model, diagram, limit, session.today()))
    case 'technology': return json(inspectTechnology(model, diagram, limit, sharedElsewhereOf(session.tree, session.scopePath())))
    // The organisation chart and the Conway map (ADR-0036 §7): what each draws, off the tree.
    case 'chart': return json(inspectChart(session.tree, openDocument(session)!, diagram, limit))
    case 'conway': return json(inspectConway(session.tree, openDocument(session)!, diagram, limit))
    case 'layer7':
    case 'container':
    case 'drawing':
      return json(inspect(model, diagram, limit))
    default: {
      const unexpected: never = diagram.kind
      return unexpected
    }
  }
}

/** The open scope as a read across the tree lays it over the index. */
/** The open scope's principles, as a read of the records lays them over the index. */
function openRecords(session: SessionView | undefined): OpenRecords | undefined {
  return session ? { path: session.scopePath(), current: session.current() } : undefined
}

function openDocument(session: SessionView | undefined): OpenDocument | undefined {
  return session ? { path: session.scopePath(), current: session.current(), today: session.today() } : undefined
}

async function readOperating(tool: OperatingRead, args: unknown, tree: TreeView | undefined, session: SessionView | undefined): Promise<AgentAnswer> {
  const model = session?.scopePath() === '' ? session.current() : (await tree?.read(''))?.model
  if (!model) return refused('agent.unknownScope', 'the organisation')
  return answerOperating(tool, withoutScope(args), model)
}

/** A read over a scope that is not open, answered from its document as it stands on disk. */
async function readElsewhere(
  tool: ReadTool, args: unknown, asked: string, tree: TreeView | undefined, register?: AgentRegister,
  who: Pick<ReadView, 'me' | 'account' | 'unkept'> = {},
): Promise<AgentAnswer> {
  const wrong = checkArguments(toolSpec(tool).inputSchema, args)
  if (wrong) return refused('agent.badArguments', wrong)
  const held = await tree?.read(asked)
  if (!held) return refused('agent.unknownScope', asked || 'the organisation')
  return answer(tool, withoutScope(args), {
    model: fromArrays(held.model),
    current: () => held.model,
    activeDiagramId: held.activeDiagramId,
    scopePath: asked,
    ancestorDecisions: held.ancestorDecisions,
    tree,
    ...(register ? { register } : {}),
    ...who,
  })
}

/** The connected client, as a write is told it: what an agent's comment says it was written via (ADR-0037 §8). */
function clientOf(shell: ShellView | undefined): Partial<WriteView> {
  const client = shell?.client()
  return client !== undefined ? { client } : {}
}

/**
 * Who the agent acts for, as the session says: the person, and the account
 * where the source has accounts. And what that source cannot keep yet, which
 * every view of the scope is told beside them.
 */
function whoOf(session: SessionView): Pick<ReadView, 'me' | 'account' | 'unkept'> {
  return {
    ...(session.me ? { me: session.me } : {}),
    ...(session.account ? { account: session.account } : {}),
    ...(session.unkept ? { unkept: session.unkept } : {}),
  }
}

function writeView(session: SessionView, over: Partial<WriteView> = {}): WriteView {
  return {
    model: session.indexed(),
    current: session.current,
    activeDiagramId: session.activeDiagramId(),
    scopePath: session.scopePath(),
    ancestorDecisions: session.ancestorDecisions(),
    ids: session.ids,
    makeId: session.makeId,
    today: session.today,
    translate: session.translate,
    containerName: session.containerName,
    ...(session.ownedElsewhere ? { ownedElsewhere: session.ownedElsewhere } : {}),
    ...(session.standInFor ? { standInFor: session.standInFor } : {}),
    ...(session.tree ? { tree: session.tree, known: (id: string) => session.tree?.lookup(id) !== undefined } : {}),
    ...(session.people ? { people: session.people } : {}),
    imageAddresses: () => new Set(session.images().map((image) => image.contentAddress)),
    ...whoOf(session),
    ...(session.mayModerate ? { mayModerate: session.mayModerate } : {}),
    ...over,
  }
}

/** The arguments without the guard, which the builders were not shown. */
/** The reads that are the session's own: its log and its pictures, which no other scope has. */
const SESSION_BOUND: readonly string[] = ['activity.list', 'images.list']

/** Without the guard and the scope, both of which the handler has already acted on. */
function withoutGuard(args: unknown): unknown {
  if (!args || typeof args !== 'object') return args
  const { ifRevision: _guard, scope: _scope, ...rest } = args as Record<string, unknown>
  void _guard
  void _scope
  return rest
}

/**
 * The revision, written into a JSON answer beside what it already says. Every
 * mutation answers with the revision it produced, so the next call can name
 * it; a refusal and a picture are left as they are.
 */
function withRevision(held: AgentAnswer, session: SessionView): AgentAnswer {
  if (!held.ok || held.content.length !== 1 || held.content[0].type !== 'text') return held
  try {
    const parsed = JSON.parse(held.content[0].text) as Record<string, unknown>
    return json({ ...parsed, revision: session.revision() })
  } catch {
    return held
  }
}

// --- the session's own: the log, undo, save, and the pictures -----------------------------

/**
 * A read of the open scope. Three need the session rather than the model:
 * the log, the pictures, and the revision on the orientation answer.
 */
function readHere(request: AgentRequest, view: ReadView, session: SessionView): AgentAnswer {
  if (request.tool === 'activity.list') return listActivity(request.args, session)
  if (request.tool === 'images.list') return listImages(view.model, session)
  if (request.tool === 'project.current') return withRevision(answer(request.tool, request.args, view), session)
  return answer(request.tool as ReadTool, request.args, view)
}

function listActivity(rawArgs: unknown, session: SessionView): AgentAnswer {
  const wrong = checkArguments(toolSpec('activity.list').inputSchema, rawArgs)
  if (wrong) return refused('agent.badArguments', wrong)
  const limit = ((rawArgs ?? {}) as { limit?: number }).limit ?? Number.POSITIVE_INFINITY
  const steps = [...session.history()].reverse().slice(0, limit).map((step) => ({
    at: new Date(step.at).toISOString(),
    // Not an enum: a step that came from elsewhere is named by its author, so
    // an agent reading the log can tell whose work it is building on.
    by: step.origin === 'agent'
      ? 'agent'
      : step.origin === 'remote' ? step.by ?? 'another author' : 'person',
    // Absent where the step named no client, which is every step this build
    // makes: a field that was always there and usually null would read as a
    // fact about the step rather than as one nobody said.
    ...(step.via !== undefined ? { via: step.via } : {}),
    what: session.translate(step.summary.key, {
      name: step.summary.name ?? '', count: step.summary.count ?? 0, asOf: step.summary.asOf ?? '', from: step.summary.from ?? '', to: step.summary.to ?? '',
    }),
    ...step.summary,
    commands: step.commands.length,
  }))
  return json({ revision: session.revision(), total: session.history().length, steps })
}

/**
 * ⌘Z, while the newest step is an agent's. A person's step on top ends the
 * run rather than being undone: it is theirs, and undoing it from a terminal
 * they are not looking at is what "a peer of the menu" must not do.
 */
/**
 * The newest step ⌘Z would take back: the newest that is not another author's.
 *
 * The session steps over a step that arrived from elsewhere rather than
 * stopping at it — a colleague's change is not ours to take back, and it does
 * not make the step of ours underneath it un-undoable either. So the check here
 * steps over it too, or the agent would be refused an undo the person at the
 * same keyboard is offered.
 */
function newestOurs(history: readonly HistoryEntry[]): HistoryEntry | undefined {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].origin !== 'remote') return history[i]
  }
  return undefined
}

/**
 * A whole driving session as one step (`agent/agentRun.ts`): the one running,
 * or the one that ended last. A step of anybody else's on top refuses it.
 */
function undoSession(session: SessionView, shell: ShellView | undefined): AgentAnswer {
  const since = shell?.driving.latest()?.since
  const of = since !== undefined ? { since: Date.parse(since) } : {}
  const run = agentRun(session.history(), of)
  if (run.steps.length === 0) {
    const top = session.history().at(-1)
    return top === undefined ? refused('agent.badArguments', 'nothing to undo') : refused('agent.notYours', 'the newest step is not this session\'s')
  }
  const undone = run.steps.map((step) => session.translate(step.summary.key, {
    name: step.summary.name ?? '', count: step.summary.count ?? 0, asOf: step.summary.asOf ?? '', from: step.summary.from ?? '', to: step.summary.to ?? '',
  }))
  if (!session.undoRun?.(of)) return refused('agent.stale', 'the session\'s steps no longer apply')
  return json({
    undone, asOneStep: true, revision: session.revision(),
    ...(run.barrier !== undefined ? { stopped: 'an earlier step of the session crossed two scopes' } : {}),
  })
}

function undoSteps(args: Record<string, unknown>, session: SessionView): AgentAnswer {
  const wanted = (args.steps as number | undefined) ?? 1
  const undone: string[] = []
  for (let n = 0; n < wanted; n += 1) {
    const top = newestOurs(session.history())
    if (!top || top.origin !== 'agent' || top.barrier !== undefined) break
    const what = session.translate(top.summary.key, {
      name: top.summary.name ?? '', count: top.summary.count ?? 0, asOf: top.summary.asOf ?? '', from: top.summary.from ?? '', to: top.summary.to ?? '',
    })
    session.undo()
    undone.push(what)
  }
  if (undone.length === 0) {
    const held = newestOurs(session.history())
    if (held?.barrier !== undefined) return refused('gesture.barrier', session.translate(held.barrier))
    // Nothing of ours at all — an empty stack, or one holding only work that
    // arrived from elsewhere — reads as nothing to undo rather than as a refusal
    // about somebody's step.
    return held === undefined ? refused('agent.badArguments', 'nothing to undo') : refused('agent.notYours')
  }
  const top = newestOurs(session.history())
  return json({
    undone,
    revision: session.revision(),
    ...(undone.length < wanted
      ? {
        stopped: top
          ? top.barrier !== undefined
            ? 'the next step crossed two scopes'
            : 'the next step is a person\'s'
          : 'nothing left to undo',
      }
      : {}),
  })
}

async function saveProject(session: SessionView): Promise<AgentAnswer> {
  try {
    await session.save()
    return json({ saved: true, revision: session.revision() })
  } catch (error) {
    return refused('agent.saveFailed', error instanceof Error ? error.message : String(error))
  }
}

function listImages(model: Model, session: SessionView): AgentAnswer {
  // Every markdown the project holds, labelled the way the page labels it.
  const documents: NamedDocument[] = [
    ...model.order.elements.flatMap((id) => (model.elements[id].description ? [{ label: model.elements[id].name, text: model.elements[id].description! }] : [])),
    ...model.order.decisions.map((id) => ({ label: decisionsOf(model)[id].title, text: decisionsOf(model)[id].body })),
    ...transitionList(model).map((plan) => ({ label: transitionLabel(plan), text: plan.body })),
  ]
  return json({
    images: session.images().map((image) => ({
      file: image.name,
      reference: imageReference(image.name),
      bytes: image.size,
      usedBy: documentsUsing(image.name, documents),
    })),
  })
}

/** How many bytes a data URL carries: three for every four base64 characters, less the padding. */
function dataUrlBytes(url: string): number {
  const comma = url.indexOf(',')
  const payload = comma >= 0 ? url.slice(comma + 1) : ''
  if (!/;base64/i.test(url.slice(0, Math.max(comma, 0)))) return payload.length
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  return Math.floor((payload.length * 3) / 4) - padding
}

/**
 * A picture in, through the same reader the page uses, so the rules — the
 * four formats, the size, the file name with the moment in it — are one set.
 */
async function uploadImage(args: Record<string, unknown>, session: SessionView): Promise<AgentAnswer> {
  const addImage = session.addImage?.bind(session)
  if (!addImage) return refused('agent.noScreen', 'no pictures are kept here')
  const name = (args.name as string).trim()
  if (!name) return refused('agent.badArguments', '"name" must not be blank')
  const data = (args.data as string).trim()
  const asUrl = /^data:([^;,]+)(;base64)?,/i.exec(data)
  const type = asUrl ? asUrl[1].toLowerCase() : (args.type as string | undefined)
  if (!type) return refused('agent.badArguments', '"type" is needed when the data is not a data: URL')
  if (asUrl && !asUrl[2]) return refused('agent.badArguments', 'the data: URL must be base64')
  const url = asUrl ? data : `data:${type};base64,${data}`
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(url.slice(url.indexOf(',') + 1))) return refused('agent.badArguments', '"data" is not base64')
  try {
    const image = await readImageFile(
      { name, type, size: dataUrlBytes(url) },
      new Set(session.images().map((image) => image.name)),
      () => Promise.resolve(url),
    )
    await addImage(image)
    const reference = imageReference(image.file)
    return json({ file: image.file, reference, markdown: `![${name.replace(/[[\]]/g, '')}](${reference})`, bytes: dataUrlBytes(url) })
  } catch (error) {
    if (error instanceof ShellError) {
      if (error.key === 'shell.imageTooBig') return refused('agent.tooLarge', `${dataUrlBytes(url)} bytes; the most is ${MAX_IMAGE_BYTES}`)
      return refused('agent.badArguments', error.key === 'shell.imageBadType' ? 'type must be image/png, image/jpeg, image/svg+xml or image/webp' : error.key)
    }
    throw error
  }
}

// --- several changes, one step ------------------------------------------------------------

/** What a batch may hold: every command-building tool, and none that draws, looks or asks the session. */
function batchable(name: string): name is ToolName {
  return isToolName(name) && isCommandTool(name)
}

/**
 * Each step is built against the model as the steps before it left it, so a
 * later step may use an id an earlier one minted — named, if it likes, with a
 * reference to that step's answer (`batchSteps.ts`) — and every step is
 * applied to that trial model, so the refusal a step would meet at the
 * reducer is met here, before the person sees anything. What lands is one
 * transaction; a dry run lands nothing and answers what would have, with what
 * it would change in the landscape's own terms (`model/diff.ts`).
 *
 * The batch's own `ifRevision` is the handler's, met before this is called;
 * a step's own is held to the revision the batch started from, rather than
 * dropped, so a caller that guarded one step is not silently unguarded.
 */
function batch(args: Record<string, unknown>, session: SessionView): AgentAnswer {
  const steps = args.steps as { tool: string; args?: unknown }[]
  if (steps.length === 0) return refused('agent.badArguments', 'a batch needs at least one step')
  if (steps.length > MOST_STEPS) return refused('agent.tooManySteps', `${steps.length} steps, the most is ${MOST_STEPS}`)
  const before = session.indexed()
  let model = before
  // Ids over the trial model, so what one step mints the next cannot mint again.
  const ids = idPolicy(() => [...model.order.elements, ...model.order.relations, ...model.order.diagrams])
  const commands: Command[] = []
  const answers: unknown[] = []
  let activeDiagramId: string | undefined
  for (const [index, step] of steps.entries()) {
    const refs = resolved(step.args ?? {}, answers, index)
    if ('ok' in refs) return refs
    const stepArgs = refs.args as Record<string, unknown>
    const wrong = stepRefused(step.tool, stepArgs, index, session, model)
    if (wrong) return wrong
    const prepared = commandFor(step.tool as ToolName, withoutGuard(stepArgs), writeView(session, {
      model, current: () => toArrays(model), ids,
      ...(activeDiagramId !== undefined ? { activeDiagramId } : {}),
    }))
    if ('ok' in prepared) {
      return refused(prepared.ok ? 'agent.badArguments' : prepared.refusal,
        `steps[${index}]${!prepared.ok && prepared.detail ? `: ${prepared.detail}` : ''}`)
    }
    const trial = apply(model, prepared.command)
    if (!trial.ok) return refused(trial.reason, `steps[${index}]`)
    model = trial.model
    commands.push(prepared.command)
    if (prepared.activeDiagramId) activeDiagramId = prepared.activeDiagramId
    const text = prepared.answer.ok && prepared.answer.content[0]?.type === 'text' ? prepared.answer.content[0].text : '{}'
    answers.push(JSON.parse(text))
  }
  if (args.dryRun === true) {
    return json({ dryRun: true, steps: answers, changes: diffModels(toArrays(before), toArrays(model)), revision: session.revision() })
  }
  session.dispatch(transaction(commands, { origin: 'agent' }), activeDiagramId ? { activeDiagramId } : undefined)
  return json({ steps: answers, revision: session.revision() })
}

/** What refuses one step before it is built: a tool a batch may not hold, a screen, another scope, a revision moved. */
function stepRefused(tool: string, args: Record<string, unknown>, index: number, session: SessionView, model: Model): AgentAnswer | undefined {
  if (!batchable(tool)) return refused('agent.badArguments', `steps[${index}]: ${tool} cannot be part of a batch`)
  const noScreen = wantsAScreen(tool, args, session, model)
  if (noScreen) return withDetail(noScreen, `steps[${index}]`)
  // A step addressed to another scope is refused, not landed here: a batch
  // is one transaction at THIS session (ADR-0012 §10).
  const asked = scopeAsked(args)
  if (asked !== undefined && asked !== session.scopePath()) {
    return refused('agent.scopeNotOpen', `steps[${index}]: ${asked || 'the organisation'} is not the scope open in the app`)
  }
  if (typeof args.ifRevision === 'number' && args.ifRevision !== session.revision()) {
    return refused('agent.stale', `steps[${index}]: the project is at revision ${session.revision()}, not ${args.ifRevision}`)
  }
  return undefined
}

/**
 * The refusal a host with no screen answers a see-tier call with, unless the tool
 * works on a sheet and a sheet is what it names. In one place for a call and a
 * batch's step: a board is as far out of reach inside a batch as outside one.
 */
function wantsAScreen(tool: ToolName, args: Record<string, unknown>, session: SessionView, model = session.indexed()): AgentAnswer | undefined {
  if (!session.noScreen) return undefined
  const spec = toolSpec(tool)
  if (spec.tier !== 'see') return undefined
  const diagram = diagramOf(model, args, session.activeDiagramId())
  if (spec.onASheet && (!diagram || diagram.kind === 'sheet')) return undefined
  return refused('agent.noScreen', `${tool} on a ${diagram?.kind ?? 'view'} needs a screen; a sheet's poster does not`)
}

function diagramOf(model: Model, args: Record<string, unknown>, active: string): Diagram | undefined {
  return model.diagrams[typeof args.diagramId === 'string' ? args.diagramId : active]
}

/**
 * Whether a picture of the view asked for would show an agent names the
 * organisation withholds from it (ADR-0036 §13): the organisation chart and
 * the Conway map draw people as the person at the screen reads them, by name.
 */
async function namesWithheldOn(args: Record<string, unknown>, session: SessionView, shell: ShellView | undefined): Promise<boolean> {
  const kind = diagramOf(session.indexed(), args, session.activeDiagramId())?.kind
  if (kind !== 'chart' && kind !== 'conway') return false
  return (await registerFor(session, shell))?.withhold === true
}

/** A picture or a pointer, where the organisation does not withhold what the picture would show. */
async function looking(
  tool: 'diagram.render' | 'focus', args: Record<string, unknown>, session: SessionView, shell: ShellView | undefined,
): Promise<AgentAnswer> {
  if (tool === 'diagram.render' && await namesWithheldOn(args, session, shell)) {
    return refused('agent.badArguments', 'the organisation withholds names from agents, and a picture of this view shows them: read it with diagram.inspect')
  }
  return seeing(tool, args, session)
}

// --- the four things only the renderer can do ------------------------------------

async function seeing(
  tool: 'diagram.render' | 'diagram.tidy' | 'diagram.route' | 'focus',
  args: Record<string, unknown>,
  session: SessionView,
): Promise<AgentAnswer> {
  // First layout on a sheet is arithmetic, and a step like any other (ADR-0048).
  const sheet = tool === 'diagram.tidy' ? diagramOf(session.indexed(), args, session.activeDiagramId()) : undefined
  if (sheet?.kind === 'sheet') return await landCommand(tool, tidySheet(args, sheet, writeView(session)), session.indexed(), session)
  const renderer = session.renderer
  if (!renderer) return refused('agent.noScreen', 'no canvas')
  const model = session.indexed()

  if (tool === 'focus') {
    const elementId = args.elementId as string
    if (!model.elements[elementId]) return refused('agent.unknownId', `element ${elementId}`)
    renderer.focus(elementId)
    return json({ elementId, name: model.elements[elementId].name, focused: true })
  }

  const diagram = diagramOf(model, args, session.activeDiagramId())
  if (!diagram) return refused('agent.unknownId', `diagram ${String(args.diagramId)}`)

  // A laid-out view is a page, pictured through its handle; nothing on it tidies or routes.
  if (isLaidOutKind(diagram.kind)) return await seeSheet(tool, diagram, args, renderer)

  try {
    await renderer.show(diagram.id)
    if (tool === 'diagram.tidy' || tool === 'diagram.route') {
      // The step the pass lands is the agent's like any other write of its
      // (`everyWrite.test.ts`): the renderer dispatches it, so it is told.
      await (tool === 'diagram.tidy' ? renderer.tidy({ origin: 'agent' }) : renderer.route({ origin: 'agent' }))
      // The report afterwards, against the model as it now stands: the loop
      // an agent runs is inspect, change, inspect again.
      const after = session.indexed()
      return json(inspect(after, after.diagrams[diagram.id] ?? diagram))
    }
    // The crop is worked out over the board as it is once it has settled — a
    // settling pass may have landed meanwhile — and as the screen draws it: a
    // board nobody has laid out is shown laid out to somebody who may only
    // read it, by a pass that is never saved.
    const settled = session.indexed()
    const drawn = renderer.drawn?.(diagram.id) ?? settled.diagrams[diagram.id] ?? diagram
    return await render(settled, drawn, args, renderer)
  } catch (error) {
    if (isLayoutRefusal(error, 'tooLarge')) {
      return refused('agent.tooLarge', `${error.count ?? '?'} boxes, the cap is ${error.limit ?? '?'}`)
    }
    if (isLayoutRefusal(error, 'cancelled')) return refused('agent.cancelled')
    if (isRendererRefusal(error)) {
      switch (error.reason) {
        case 'hidden': return refused('agent.windowHidden')
        case 'busy': return refused('agent.busy')
        case 'gone': return refused('agent.noAnswer', 'the board went away')
      }
    }
    return refused('agent.noAnswer', error instanceof Error ? error.message : String(error))
  }
}

/**
 * A laid-out view, which has no geometry and so neither settles nor crops
 * (ADR-0012 §6).
 *
 * Tidy and route are refused rather than quietly doing nothing: a sheet's
 * layout is arithmetic over the trees, so "make this tidier" is a question
 * about the model — move a capability, order the phases — and answering it
 * with silence would leave an agent waiting for a pass that never runs.
 */
async function seeSheet(
  tool: 'diagram.render' | 'diagram.tidy' | 'diagram.route' | 'focus',
  diagram: Diagram,
  args: Record<string, unknown>,
  renderer: RendererView,
): Promise<AgentAnswer> {
  if (tool !== 'diagram.render') {
    return refused('agent.badArguments', `a ${diagram.kind} is laid out: there is nothing to tidy or route`)
  }
  if (!renderer.sheet) return refused('agent.noScreen', 'no page')
  const maxPixels = (args.maxPixels as number | undefined) ?? DEFAULT_MAX_PIXELS
  const width = args.pageWidth as number | undefined
  if (width !== undefined && (!Number.isInteger(width) || width < 320 || width > 8000)) {
    return refused('agent.badArguments', '"pageWidth" is CSS pixels, a whole number from 320 to 8000')
  }
  try {
    const shot = await renderer.sheet(diagram.id, { maxPixels, ...(width !== undefined ? { width } : {}) })
    return {
      ok: true,
      content: [
        { type: 'image', data: toBase64(shot.png), mimeType: 'image/png' },
        {
          type: 'text',
          text: JSON.stringify({
            diagramId: diagram.id,
            kind: diagram.kind,
            width: shot.width,
            height: shot.height,
            pixelRatio: shot.pixelRatio,
            note: `A ${diagram.kind} is laid out from the model: ask diagram.inspect for its rows.`,
          }, undefined, 2),
        },
      ],
    }
  } catch (error) {
    if (isRendererRefusal(error)) {
      switch (error.reason) {
        case 'hidden': return refused('agent.windowHidden')
        case 'busy': return refused('agent.busy')
        case 'gone': return refused('agent.noAnswer', 'the page went away')
      }
    }
    return refused('agent.noAnswer', error instanceof Error ? error.message : String(error))
  }
}

/**
 * The board as pixels, with the transform it was drawn with, so a pixel maps
 * back to a flow coordinate: `flowX = bounds.x - padding + px / pixelRatio`.
 * Cropped to the named elements or region when asked; the whole board is the
 * fallback, and a whole landscape at four megapixels is a thumbnail — which
 * is why the description tells the agent to crop.
 */
async function render(
  model: Model, diagram: Diagram, args: Record<string, unknown>, renderer: RendererView,
): Promise<AgentAnswer> {
  let bounds: Rect | undefined
  if (Array.isArray(args.elementIds) && args.elementIds.length > 0) {
    for (const id of args.elementIds as string[]) {
      if (!model.elements[id]) return refused('agent.unknownId', `element ${id}`)
      if (!placedOn(diagram, id)) return refused('agent.notDrawn', id)
    }
    const box = boundsOf(model, diagram, args.elementIds as string[])
    bounds = box && expandRect(box, CROP_MARGIN)
  } else if ([args.x, args.y, args.width, args.height].every((v) => typeof v === 'number')) {
    bounds = { x: args.x as number, y: args.y as number, width: args.width as number, height: args.height as number }
  } else {
    const rects = diagram.order.members
      .filter((id) => model.elements[id])
      .map((id) => placementRect(nodeFigure(model.elements[id], placedOn(diagram, id)!.zone), placedOn(diagram, id)!))
    const drawn = unionRects(rects)
    bounds = diagram.kind === 'layer7'
      ? unionRects([canvasRect(diagram), ...(drawn ? [drawn] : [])])
      : drawn
  }
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return refused('agent.notDrawn', 'nothing to draw')

  const maxPixels = (args.maxPixels as number | undefined) ?? DEFAULT_MAX_PIXELS
  const width = bounds.width + RENDER_PADDING * 2
  const height = bounds.height + RENDER_PADDING * 2
  // At most two image pixels per flow pixel — a retina screen — and fewer
  // when the region would otherwise overflow the budget. Two decimals,
  // rounded down, for the same reason the export rounds down.
  const pixelRatio = Math.max(0.05, Math.floor(Math.min(2, Math.sqrt(maxPixels / (width * height))) * 100) / 100)

  const png = await renderer.capture({ bounds, pixelRatio, padding: RENDER_PADDING })
  return {
    ok: true,
    content: [
      { type: 'image', data: toBase64(png), mimeType: 'image/png' },
      {
        type: 'text',
        text: JSON.stringify({
          diagramId: diagram.id,
          bounds,
          padding: RENDER_PADDING,
          pixelRatio,
          width: Math.round(width * pixelRatio),
          height: Math.round(height * pixelRatio),
          toFlow: 'flowX = bounds.x - padding + px / pixelRatio; flowY = bounds.y - padding + py / pixelRatio',
        }, undefined, 2),
      },
    ],
  }
}

// --- MCP resources: descriptions and decisions, readable without a call ---------------

/**
 * A resource URI carries the scope's path (ADR-0012, step 13):
 * `lvarch://acme/retail/element/erp/description`. The organisation's own path
 * is empty, so its resources read `lvarch://element/…` — which is also the
 * form every URI had before the tree existed, and on read a URI with no path
 * means the scope that is open. Listed with the path, so what a client keeps
 * is an address and not a position.
 */
function listResources(model: Model, ancestorDecisions: readonly Adr[], scopePath: string): AgentAnswer {
  const prefix = scopePath ? `${RESOURCE_SCHEME}${scopePath}/` : RESOURCE_SCHEME
  const resources: { uri: string; name: string; mimeType: string; description: string }[] = []
  for (const id of model.order.elements) {
    const element = model.elements[id]
    if (!element.description?.trim()) continue
    resources.push({
      uri: `${prefix}element/${id}/description`,
      name: element.name,
      mimeType: 'text/markdown',
      description: `The documentation of ${element.name} (${element.kind}).`,
    })
  }
  const own = decisionsOf(model)
  const decisions = [
    ...ancestorDecisions.map((adr) => ({ adr, scope: 'group' })),
    ...model.order.decisions.map((id) => ({ adr: own[id], scope: own[id].subjectId ? 'application' : 'landscape' })),
  ]
  for (const { adr, scope } of decisions) {
    resources.push({
      uri: `${prefix}decision/${adr.id}`,
      name: `${formatAdrNumber(adr.number)} ${adr.title}`,
      mimeType: 'text/markdown',
      description: `A ${scope} decision record, ${adr.status}.`,
    })
  }
  return json({ resources })
}

async function readResource(
  view: { model: Model; ancestorDecisions: readonly Adr[]; scopePath: string } | undefined,
  args: unknown,
  tree: TreeView | undefined,
): Promise<AgentAnswer> {
  const uri = (args as { uri?: unknown } | undefined)?.uri
  if (typeof uri !== 'string' || !uri.startsWith(RESOURCE_SCHEME)) return refused('agent.unknownId', String(uri))
  const segments = uri.slice(RESOURCE_SCHEME.length).split('/')
  // The path is everything before the first `element` or `decision`; none
  // is the open scope, whichever it is.
  const at = segments.findIndex((segment) => segment === 'element' || segment === 'decision')
  if (at === -1) return refused('agent.unknownId', uri)
  const scope = segments.slice(0, at).join('/')
  const path = segments.slice(at)
  let model: Model
  let ancestorDecisions: readonly Adr[]
  if (view && (at === 0 || scope === view.scopePath)) {
    ({ model, ancestorDecisions } = view)
  } else {
    // With nothing open, a URI with no path is read as the organisation's,
    // whose own URIs have none (ADR-0019): `scope` is already '' then.
    const held = await tree?.read(scope)
    if (!held) return refused('agent.unknownScope', scope)
    model = fromArrays(held.model)
    ancestorDecisions = held.ancestorDecisions
  }
  if (path[0] === 'element' && path[2] === 'description') {
    const element = model.elements[path[1]]
    if (!element) return refused('agent.unknownId', uri)
    return json({ contents: [{ uri, mimeType: 'text/markdown', text: element.description ?? '' }] })
  }
  if (path[0] === 'decision') {
    const adr = decisionsOf(model)[path[1]] ?? ancestorDecisions.find((held) => held.id === path[1])
    if (!adr) return refused('agent.unknownId', uri)
    const head = `# ${adr.title}\n\n*${formatAdrNumber(adr.number)} · ${adr.status} · ${adr.date}*\n\n`
    return json({ contents: [{ uri, mimeType: 'text/markdown', text: head + adr.body }] })
  }
  return refused('agent.unknownId', uri)
}
