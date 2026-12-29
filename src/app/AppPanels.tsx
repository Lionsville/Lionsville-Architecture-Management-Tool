// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the shell draws, over its parts (`shellParts.ts`): one of its three
 * screens, the home's history, the standing notices and the providers'
 * strips, and the dialogs that outlive a scope.
 */
import type { ImageEntry } from '../model/imageName'
import { PicturesProvider } from '../documentation/ui/Pictures'
import { useCallback, useMemo, useRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { LanguageProvider } from '../i18n'
import type { StringKey } from '../i18n'
import { sourceIsReadOnly } from '../platform/workingSource'
import type { ConnectAgentDialog as ConnectAgentDialogShape } from './dialogs/ConnectAgentDialog'
import type { PreferencesPage as PreferencesPageShape } from './frame/PreferencesPage'
import { lazyPart } from '../widgets/lazyPart'
import { arrivingDialog, arrivingPage } from '../widgets/Arriving'
import { ShareLinkDialog } from './dialogs/ShareLinkDialog'
import { ErrorBoundary } from './ErrorBoundary'
import { HistoryPage } from './history/lazyHistoryPage'
import { useHistoryPlace } from './history/useHistoryPlace'
import { useRecordChangesAccess } from './history/useRecordChangesAccess'
import { SnapshotDialog } from './history/SnapshotDialog'
import { FirstRun } from '../organisation/FirstRun'
import { OrganisationScreen } from '../organisation/OrganisationScreen'
import { OrganisationOver } from './OrganisationOver'
import { ProjectWorkspace } from './ProjectWorkspace'
import { flattenScopes, sharedScopes } from '../projects/scope'
import { sourceKey } from '../platform/workingSource'
import { recentFrom, RECENT_KEY, stillThere } from '../session/recentPlaces'
import type { ScopeSnapshot } from '../projects/scope'
import { scopeDisplayName } from '../projects/scopeLabel'
import { ROOT_SCOPE } from '../projects/scopePath'
import type { ScopePath } from '../projects/scopePath'
import { useServedBy } from '../organisation/useServedBy'
import type { HomeStore } from '../organisation/HomeRecords'
import type { ScopeSession } from './useModelSession'
import { watchTreeShape } from './treeShape'
import type { ShellParts } from './shellParts'
import type { BarButtonProps, SourceChromeProps } from '../ports/ProviderParts'
import { sourceLabel } from './ShellToolbar'
import type { ToolbarChip } from './ShellToolbar'
import { reasonIn } from './messageFor'
import { checkMarking, CheckMarkingContext } from '../session/checkMarking'
import type { CheckMarking } from '../session/checkMarking'
import { useWriteIn } from '../session/writeIn'
import { takenUpHere } from './sheetMapping'

/** One of the three: nowhere to keep anything yet, a scope open, or a home. */
export function AppScreen({ parts }: { parts: ShellParts }) {
  const { props, nav } = parts
  if (props.provider?.sourceNeeded) {
    /* Nowhere to keep anything yet, where the host needs a way in taken
       first. Not the picker: there is nowhere for a scope to be until this is
       answered, and offering a list of scopes kept inside the app is offering
       the thing ADR-0003 removed. */
    return <FirstRun waysIn={parts.provider.offered ?? []} textSize={parts.services.prefs.textSize} onTextSizeChange={parts.services.prefs.chooseTextSize} language={parts.services.prefs.language} onLanguageChange={parts.services.prefs.chooseLanguage} s={parts.services.s} />
  }
  if (nav.project) return <OpenWorkspace parts={parts} project={nav.project} />
  return <Home parts={parts} />
}

/** The menu on a host that has none of its own (ADR-0005): the same on both screens. */
function overflowFor(parts: ShellParts, can: { history: boolean; scope: boolean }) {
  const { commands: { bus } } = parts
  if (parts.hostMenu) return undefined
  return {
    ...parts.provider.overflowSource,
    can: { connect: Boolean(parts.provider.offered?.some((way) => way.hostMenu)), picture: parts.frame.get().screen?.boardUp === true, ...can },
    ...(parts.props.visiting ? { visiting: parts.props.visiting.holdsWork ? 'copy' as const : true } : {}),
    onCommand: bus.send,
  }
}

/**
 * May this person change the scope at this path? What the workspace is told
 * about the scope it opens, asked of any scope: the source may be read-only as
 * a whole, or its provider may say so per scope (`AppProvider.readOnlyAt`).
 */
function writableFor(parts: ShellParts): (path: ScopePath) => boolean {
  const { source, props } = parts
  return (path) => !(sourceIsReadOnly(source) || (props.provider?.readOnlyAt?.(path) ?? false))
}

/**
 * What the open scope's session is handed to: the provider's own taker, and —
 * where the source publishes steps — the listener that reads the tree again
 * after a step that changes its shape (`treeShape.ts`). One function, and the
 * same one while neither half changes: the workspace hands its session over
 * again whenever this does.
 */
function useScopeSessionTaker(parts: ShellParts): ((session: ScopeSession) => (() => void) | void) | undefined {
  const take = parts.provider.takeScopeSession
  const publishes = parts.props.provider?.publishesSteps ?? false
  // Read through a ref, never a dependency: `treeChanged` is a new function
  // on every render of the shell (the index hook answers a fresh object), and
  // a taker that changed with it was a session taken back from the provider
  // and handed over again on every render — which a provider that publishes
  // steps answered by sending what it still held a second time, and the far
  // end refused the second create as an id it already had.
  const readAgain = useRef(parts.writes.treeChanged)
  readAgain.current = parts.writes.treeChanged
  // Through a ref for the same reason, and asked at the read: while the source
  // says it is not connected, the read is skipped (`treeShape.ts`).
  const connected = useRef(parts.props.provider?.connected)
  connected.current = parts.props.provider?.connected
  const both = useCallback((session: ScopeSession) => {
    const watching = watchTreeShape(
      session.steps.onChange, () => readAgain.current(), undefined, () => connected.current?.() ?? true,
    )
    const taken = take?.(session)
    return () => {
      watching()
      if (typeof taken === 'function') taken()
    }
  }, [take])
  return publishes ? both : take
}

/** The ⋯ in row one. */
export function frameOverflow(parts: ShellParts, scope: boolean) {
  return overflowFor(parts, scope ? { history: parts.props.repositories.history !== undefined, scope: true } : { history: parts.home.history.available, scope: false })
}

function OpenWorkspace({ parts, project }: { parts: ShellParts; project: ScopeSnapshot }) {
  const { props, services: { toasts, prefs, s, reportKept }, nav, writes, ancestry, prompts, host } = parts
  const onSession = useScopeSessionTaker(parts)
  return (
    <ProjectWorkspace
      // Remounting on a project switch is the mechanism, not an accident:
      // the session's undo stack, aliases and pending batches belong to
      // one project and must not survive into another.
      key={`${project.path}#${nav.reloadKey}`}
      project={project}
      source={{
        repositories: props.repositories,
        watch: nav.watchOpenProject,
        // Two facts about where work is kept that the workspace reads as
        // its own: whether it may be written at all, and what this source
        // means by the words on the bar.
        readOnly: sourceIsReadOnly(parts.source) || (props.provider?.readOnlyAt?.(project.path) ?? false),
        status: props.provider?.status,
        writeAfterMs: props.provider?.writeAfterMs,
        pendingSteps: props.provider?.pendingSteps,
        onWork: props.provider?.onWork,
        onSession,
        publishesSteps: props.provider?.publishesSteps ?? false,
        writable: writableFor(parts),
        comments: props.provider?.comments,
        recentActivity: props.provider?.recentActivity,
        unreadableKey: props.provider?.sayings?.unreadableKey,
        onResult: reportKept,
      }}
      tree={{
        index: parts.tree.index,
        indexAnswered: parts.tree.answered,
        scopeModels: parts.tree.models,
        scopes: parts.organisation.tree,
        ancestorDecisions: ancestry.ancestorDecisions,
        groupName: ancestry.groupName,
        groupClient: ancestry.groupClient,
        models: writes.readTreeModels,
        carryOut: writes.carryOut,
        onAdoptScopes: writes.adoptScopes,
        readScope: writes.readScope,
        onChanged: writes.treeChanged,
      }}
      navigation={{
        crumbs: ancestry.crumbs, onGoHome: nav.goHome, onOpenScope: nav.openScopeAt, onReload: nav.reloadOpenProject, initialPage: nav.initialPage,
        onShareLink: parts.share.shareTo,
        // The People page is the organisation's, on its home: an assignment's *Open in People* goes there with the person picked.
        ...(parts.people ? { onOpenPeople: (person: string) => parts.agent.openSomewhere({ scope: '', page: 'people', select: person }) } : {}),
        // Read over this scope, which stays open: the operating model is one model, wherever it is read from.
        onOpenUnitResponsibilities: (unitId: string) => parts.agent.openSomewhere({ scope: project.path, page: 'operating', tab: 'responsibilities', look: `unit=${encodeURIComponent(unitId)}` }),
        onOpenBlock: parts.agent.openBlock,
        over: <OrganisationOver parts={parts} />,
        onLeaveOver: parts.agent.leaveForView,
      }}
      host={{
        commands: parts.commands.bus.on,
        hostMenu: parts.hostMenu,
        showShortcuts: () => parts.commands.bus.send({ type: 'shortcuts' }),
        onUnsavedWork: host.onUnsavedWork,
        windowChrome: parts.windowChrome,
        controls: props.hostControls,
        diagnostics: props.diagnostics,
      }}
      files={{
        documents: props.documents,
        interchange: props.interchange,
        askPassword: prompts.password.askPassword,
        landing: prompts.openInto.prompts,
        chooseDestination: props.provider?.destination,
        onCopySaved: parts.copies.note,
      }}
      snapshots={{ history: props.repositories.history, note: historyNote(parts), kept: props.provider?.historyKept }}
      agent={{ onSession: parts.agent.registerAgentSession }}
      shell={{
        s, language: prefs.language, notify: toasts.notify, makeId: props.makeId,
        problem: parts.services.problem, drawingOrigin: props.provider?.drawingOrigin, people: parts.people,
        folds: parts.folds,
      }}
      preferences={{ initial: prefs.preferences, onChange: prefs.savePreferences, savedFilters: parts.savedFilters }}
    />
  )
}

/**
 * *Served by* on every home (ADR-0036, amended 11 October 2026), off the
 * shell's index: each edit a step in the scope that keeps the unit, under
 * that scope's rights, and the tree read again once it lands.
 */
function useHomeServedBy(parts: ShellParts) {
  const { services: { s, toasts, failed }, organisation, nav } = parts
  const scopeName = useMemo(() => {
    const everyScope = flattenScopes(organisation.tree)
    return (path: ScopePath) => (path === ROOT_SCOPE ? s('common.organisation') : scopeDisplayName(path, everyScope, s('common.organisation')))
  }, [organisation.tree, s])
  const { openScopeAt } = nav
  return useServedBy({
    index: parts.tree.index, scopes: parts.props.repositories.scopes, writable: writableFor(parts), onTreeChanged: parts.writes.treeChanged,
    notify: toasts.notify, failed, onOpen: useCallback((path: ScopePath, id: string) => openScopeAt(path, { page: 'element', id }), [openScopeAt]),
    today: parts.todayDay, scopeName, s,
  })
}

/**
 * Marking a finding as intended from a home's Checks page (ADR-0036,
 * amended): nothing is open, so a mark is the step of the scope that keeps
 * it, under that scope's rights, and the tree is read again once it lands.
 */
function useHomeMarking(parts: ShellParts): CheckMarking {
  const { services: { s, toasts }, source, props } = parts
  const readOnlyAt = props.provider?.readOnlyAt
  const writable = useMemo(() => (path: ScopePath) => !(sourceIsReadOnly(source) || (readOnlyAt?.(path) ?? false)), [source, readOnlyAt])
  const writeIn = useWriteIn({ scopes: props.repositories.scopes, writable, onTreeChanged: parts.writes.treeChanged })
  const { index } = parts.tree
  const { notify } = toasts
  return useMemo(
    () => checkMarking({ index, writable, writeIn, today: parts.todayDay, onRefused: (key) => notify(s(key), 'error') }),
    [index, writable, writeIn, parts.todayDay, notify, s],
  )
}

/** Nothing is open on a home: a reader of a record's changes there names the scope it reads, and one that names none means the organisation. */
const AT_THE_ORGANISATION = () => ROOT_SCOPE

/**
 * Where a home writes its topics (ADR-0042) and its building blocks and
 * evaluations (ADR-0043): the source's scopes, its index to move one by, the
 * tree's index to read, and — once a step lands — the listing and the index
 * read again, so every home draws the change from either end.
 */
function useHomeTopics(parts: ShellParts): HomeStore {
  const { repositories } = parts.props
  const { refresh } = parts.organisation
  const { notify } = parts.services.toasts
  const written = useRef(parts.writes.treeChanged)
  written.current = parts.writes.treeChanged
  const treeIndex = parts.tree.index
  const { makeId, hostControls, documents } = parts.props
  const changes = useRecordChangesAccess({ history: repositories.history, scopes: repositories.scopes, here: AT_THE_ORGANISATION })
  return useMemo(() => ({
    scopes: repositories.scopes, index: repositories.index, images: repositories.images, notify, treeIndex, makeId,
    ...(changes ? { changes } : {}),
    copyText: (text: string) => hostControls.copyText(text),
    saveDocument: (doc: { name: string; mediaType: string; text: string }) => documents.save(doc),
    written: () => { refresh(); written.current() },
  }), [repositories, refresh, notify, treeIndex, makeId, hostControls, documents, changes])
}

function Home({ parts }: { parts: ShellParts }) {
  const { props, services: { prefs, s }, nav, findings, organisation } = parts
  const { openScopeAt } = nav
  const servedBy = useHomeServedBy(parts)
  const topics = useHomeTopics(parts)
  const marking = useHomeMarking(parts)
  const { index, models } = parts.tree
  const treeRead = useMemo(() => ({ index, models }), [index, models])
  // *Continue* leads back into the organisation's work: a scope only this person sees is reached from the tree.
  const recentHere = stillThere(
    recentFrom(prefs.readPreferences()[RECENT_KEY], sourceKey(parts.source)),
    (path) => path === ROOT_SCOPE || flattenScopes(sharedScopes(organisation.tree)).some((one) => one.path === path),
  )
  // The home's own document shows the home scope's pictures, as a workspace
  // shows its scope's.
  return (
    <PicturesProvider
      source={props.repositories.images}
      scope={organisation.root?.id ?? ''}
      library={organisation.root?.images ?? NO_PICTURES}
      onFailure={parts.services.failed.bind(undefined, 'pictures')}
    >
      <CheckMarkingContext.Provider value={marking}>
        <OrganisationScreen
          organisation={parts.organisation}
          examples={props.examples}
          {...(props.onVisitExample ? { onVisitExample: props.onVisitExample } : {})}
          onShareScope={(scope) => parts.share.shareTo({ scope, page: 'home' })}
          // A topic is read in the organisation's catalogue, by its path (ADR-0042): that is its address.
          onShareTopic={(topic) => parts.share.shareTo({ scope: ROOT_SCOPE, page: 'topics', id: topic })}
          order={parts.order.order}
          onOrderChange={parts.order.chooseOrder}
          source={parts.source}
          sourceDescription={props.provider?.description}
          sourceSayings={props.provider?.sayings}
          sourceChip={parts.provider.chip}
          chipPanel={chipPanelFor(parts)}
          sourcePage={sourcePageFor(parts)}
          chipFace={chipFaceFor(parts)}
          waysIn={parts.provider.offered}
          publishesSteps={props.provider?.publishesSteps ?? false}
          onGoHome={nav.goHome}
          findings={findings.treeFindings}
          checkMarks={marking.marks}
          treeRead={treeRead}
          register={findings.register}
          technology={findings.technology}
          initiatives={findings.initiatives}
          localObservations={findings.localObservations}
          platformTree={findings.platformTree}
          takenUp={takenUpHere(index, organisation.at)}
          onOpenRegisterRow={(path, id) => openScopeAt(path, { page: 'element', id })}
          onOpenRegisterPage={(path, id) => openScopeAt(path, { page: 'document', id })}
          onLinkFromRegister={(path, id, to) => openScopeAt(path, { page: 'link', id, to })}
          pageRequest={parts.agent.orgPageRequest}
          onPageChange={parts.agent.setOrgPage}
          people={parts.people}
          servedBy={servedBy}
          writable={writableFor(parts)}
          principlesAt={index.principlesAt}
          topics={topics}
          recent={recentHere}
          onContinue={(place) => parts.agent.openSomewhere({ scope: place.scope, page: place.page, ...(place.id !== undefined ? { id: place.id } : {}) })}
          onOpenFile={() => parts.commands.bus.send({ type: 'open' })}
          today={parts.todayDay}
          language={prefs.language}
          s={s}
          windowChrome={parts.windowChrome}
        />
      </CheckMarkingContext.Provider>
    </PicturesProvider>
  )
}

/** A home with no document has no pictures: the same empty library every time. */
const NO_PICTURES: readonly ImageEntry[] = []

/** Where the source keeps its history, in its provider's sentence, where it gave one. */
function historyNote(parts: ShellParts): string | undefined {
  const key = parts.props.provider?.historyNoteKey
  return key === undefined ? undefined : parts.services.s(key as StringKey)
}

/** The home's snapshot and history, while nothing is open (`useHomeParts`). */
export function HomeHistoryDialogs({ parts }: { parts: ShellParts }) {
  const { services: { prefs, s }, home } = parts
  const { history } = home
  useHistoryPlace(history)
  return (
    <>
      <SnapshotDialog
        open={history.dialogOpen}
        keeping={history.keeping}
        draft={history.draft}
        onCancel={history.closeDialog}
        onTake={history.take}
        note={historyNote(parts)}
        of={home.scopeLabel(parts.nav.home)}
        s={s}
      />
      <HistoryPage
        open={history.pageOpen}
        onClose={history.closePage}
        entries={history.entries}
        chosen={history.chosen}
        onChoose={history.choose}
        current={home.model}
        subject={history.subject}
        onSubjectChange={history.setSubject}
        scopes={history.places.map((place) => home.scopeLabel(place))}
        onRestore={history.restore}
        onLabel={history.label}
        language={prefs.language}
        s={s}
      />
    </>
  )
}

/**
 * What pressing the chip opens, where the open source's provider gave a panel:
 * inside the language and in a boundary of its own, for the reason a chrome is,
 * and handed what a chrome is handed.
 */
function chipPanelFor(parts: ShellParts): ((close: () => void) => ReactNode) | undefined {
  const { props, services: { prefs, s }, provider } = parts
  const Panel = provider.ChipPanel
  if (!Panel) return undefined
  return (close) => (
    <ErrorBoundary where="sourceChipPanel" diagnostics={props.diagnostics} controls={props.hostControls} s={s}>
      <LanguageProvider language={prefs.language}>
        <Panel {...chromeProps(parts, provider.openProvider)} close={close} />
      </LanguageProvider>
    </ErrorBoundary>
  )
}

/** A page of the open source's provider's own, in the language and a boundary of its own. */
function sourcePageFor(parts: ShellParts): ((page: string, onClose: () => void) => ReactNode) | undefined {
  const { props, services: { prefs, s }, provider } = parts
  const pages = props.provider?.pages
  if (!pages) return undefined
  return (page, onClose) => {
    const Page = pages.find((one) => one.page === page)?.Page
    if (!Page) return null
    return (
      <ErrorBoundary where="sourcePage" diagnostics={props.diagnostics} controls={props.hostControls} s={s}>
        <LanguageProvider language={prefs.language}>
          <Page {...chromeProps(parts, provider.openProvider)} page={page} onClose={onClose} />
        </LanguageProvider>
      </ErrorBoundary>
    )
  }
}

/**
 * What the chip looks like where the open source's provider drew it a face:
 * inside the language and in a boundary of its own, for the reason a panel is.
 * A face that throws is drawn as nothing, and the chip is then its label again
 * (`SourceChipView`'s `fallback`), which is what it would have said anyway.
 */
function chipFaceFor(parts: ShellParts): ((open: boolean, fallback: ReactNode) => ReactNode) | undefined {
  const { props, services: { prefs, s }, provider } = parts
  const Face = provider.ChipFace
  if (!Face) return undefined
  return (open, fallback) => (
    <ErrorBoundary
      where="sourceChipFace" diagnostics={props.diagnostics} controls={props.hostControls} s={s} fallback={fallback}
    >
      <LanguageProvider language={prefs.language}>
        <Face label={sourceLabel(parts.source, s, provider.chip, props.provider?.sayings?.labelKey)} open={open} />
      </LanguageProvider>
    </ErrorBoundary>
  )
}

/**
 * The open source's provider's own button in the bar, where it drew one:
 * inside the language and in a boundary of its own that draws nothing where
 * it throws — a crash screen in a bar would cost the bar — and handed which
 * bar it is in, the way about, where the app is and the cheap half of what a
 * chrome is handed.
 */
export function frameBarButton(parts: ShellParts, where: 'workspace' | 'organisation'): ReactNode {
  const { props, services: { prefs, s, toasts }, provider, agent } = parts
  const Button = provider.BarButton
  if (!Button) return undefined
  return (
    <ErrorBoundary where="sourceBarButton" diagnostics={props.diagnostics} controls={props.hostControls} s={s} fallback={null}>
      <LanguageProvider language={prefs.language}>
        <Button
          where={where} open={agent.openSomewhere} screen={agent.screen ?? agent.screenNow()} movedBy={agent.movedBy}
          notify={toasts.notify} session={where === 'workspace' ? provider.openScope : undefined} own={provider.own}
          {...(props.provider?.frame?.Panel ? { panel: sourcePanelOf(agent) } : {})}
        />
      </LanguageProvider>
    </ErrorBoundary>
  )
}

/** The source's own frame panel as its bar button reads and moves it: open where the frame holds it, set without moving anything else. */
function sourcePanelOf(agent: ShellParts['agent']): NonNullable<BarButtonProps['panel']> {
  const screen = agent.screen ?? agent.screenNow()
  return { open: screen.panel === 'source', set: (open) => agent.setPanel(open ? 'source' : undefined) }
}

/**
 * The chip on the workspace's bar: only where the open source's provider gave a
 * word, a panel or a face for it. Every source that ships has none, and its
 * chip stays on the organisation's home alone.
 */
export function frameChip(parts: ShellParts): ToolbarChip | undefined {
  const { chip, ChipPanel, ChipFace } = parts.provider
  if (!chip && !ChipPanel && !ChipFace) return undefined
  return {
    source: parts.source, describeKey: parts.props.provider?.description, labelKey: parts.props.provider?.sayings?.labelKey, chip,
    panel: chipPanelFor(parts), face: chipFaceFor(parts),
  }
}

/**
 * What one provider's chrome, or a panel of its own, is handed: the open
 * scope's session and the provider's own parts where it answers for the
 * source that is open, and to nobody else; the way about; and the app's ways
 * of saying something and of keeping a preference.
 */
export function chromeProps(parts: ShellParts, kind: string): SourceChromeProps {
  const { services: { prefs, toasts }, agent, provider } = parts
  const opened = kind === provider.openProvider
  return {
    current: opened,
    session: opened ? provider.openScope : undefined,
    own: opened ? provider.own : undefined,
    open: agent.openSomewhere,
    screen: agent.screen ?? agent.screenNow(),
    movedBy: agent.movedBy,
    notify: toasts.notify,
    preferences: { read: prefs.readPreferences, write: prefs.writePreference },
    reread: () => {
      parts.nav.reloadOpenProject()
      parts.writes.treeChanged()
    },
    // A refusal said in the person's words: a chrome says the reason as it is.
    flush: () => (provider.openScope?.flush?.() ?? Promise.resolve()).catch((cause: unknown) => {
      throw new Error(reasonIn(cause, parts.services.s))
    }),
    ...(opened && parts.props.provider?.back ? { back: parts.props.provider.back } : {}),
  }
}

/** The standing notices, and every registered provider's own strip. */
export function AppNotices({ parts }: { parts: ShellParts }) {
  const { props, services: { prefs, s }, provider } = parts
  return (
    <>
      {provider.chromes.map(({ kind, chrome: Chrome }) => (
        /* Inside the theme and inside the language, so a provider's strip is
           in this person's dark mode and this person's German; beside the
           app's own notices rather than around the screens, because it is one
           of them. In a boundary of its own for the reason the canvas has
           one: a strip somebody else wrote falling over must cost the strip
           and not the window — and one boundary EACH, so it does not cost the
           next provider's strip either.

           Every registration, open or not: the provider whose way in has just
           been pressed is by definition not the source yet, and its dialog has
           to be somewhere. The session goes to the one that answers for the
           source that is open, and to nobody else. */
        <ErrorBoundary
          key={kind}
          where="sourceChrome"
          diagnostics={props.diagnostics}
          controls={props.hostControls}
          s={s}
        >
          <LanguageProvider language={prefs.language}>
            <Chrome {...chromeProps(parts, kind)} />
          </LanguageProvider>
        </ErrorBoundary>
      ))}
    </>
  )
}

/**
 * The preferences and the agent's connection are asked for from a menu and
 * outlive a scope, never part of the first view: each arrives the first time
 * it is opened, in a script of its own (`widgets/lazyPart`).
 */
const PreferencesPage = lazyPart<ComponentProps<typeof PreferencesPageShape>>(
  () => import('./frame/PreferencesPage').then((held) => held.PreferencesPage), { until: (props) => props.open, fallback: arrivingPage },
)
const ConnectAgentDialog = lazyPart<ComponentProps<typeof ConnectAgentDialogShape>>(
  () => import('./dialogs/ConnectAgentDialog').then((held) => held.ConnectAgentDialog), { until: (props) => props.open, fallback: arrivingDialog },
)

/** The pages that are this person's rather than a scope's: drawn in the frame's main column, whichever screen is up. */
export function FramePages({ parts }: { parts: ShellParts }) {
  const { props, services: { prefs, s }, machine, provider } = parts
  const { updates } = machine
  const PreferencesPanel = provider.PreferencesPanel
  return (
    <PreferencesPage
      inBrowser={!parts.hostMenu}
      open={machine.open}
      onClose={() => machine.setOpen(false)}
      language={prefs.language}
      onLanguageChange={prefs.chooseLanguage}
      themeMode={prefs.themeMode}
      onThemeChange={prefs.chooseTheme}
      order={parts.order.order}
      onOrderChange={parts.order.chooseOrder}
      density={prefs.density}
      onDensityChange={prefs.chooseDensity}
      textSize={prefs.textSize}
      onTextSizeChange={prefs.chooseTextSize}
      editor={prefs.preferences}
      onEditorChange={prefs.savePreferences}
      {...(parts.host.updateSettings && updates ? { updates: { checkAutomatically: updates.checkAutomatically, channel: updates.channel, onChange: machine.changeUpdates } } : {})}
      {...(PreferencesPanel ? {
        sourcePanel: (
          <ErrorBoundary where="sourcePreferencesPanel" diagnostics={props.diagnostics} controls={props.hostControls} s={s}>
            <PreferencesPanel own={provider.own} notify={parts.services.toasts.notify} />
          </ErrorBoundary>
        ),
      } : {})}
      s={s}
    />
  )
}

export function AppDialogs({ parts }: { parts: ShellParts }) {
  const { props, services: { s }, agentServer, provider, prompts } = parts
  const AgentPanel = provider.AgentPanel
  return (
    <>
      {prompts.password.dialog}
      {prompts.openInto.dialogs}
      {/* Invisible; the home's Open… clicks it. Beside the dialog rather than on
          the screen, because the home does not own the working file either. */}
      {parts.nav.project ? null : parts.home.picker.input}
      <ConnectAgentDialog
        open={agentServer.dialogOpen}
        onClose={agentServer.closeDialog}
        status={props.agent ? agentServer.status : undefined}
        onEnabledChange={agentServer.changeEnabled}
        onModeChange={agentServer.changeMode}
        onNewToken={agentServer.newToken}
        copyText={props.hostControls.copyText}
        /* Built here rather than named there, so the dialog stays a dialog: it
           places what it is handed, and the session, the trail and the
           boundary are this file's to wire. The boundary is the chromes'
           reasoning inside a dialog — a panel somebody else wrote falling over
           must cost the panel and not the window. */
        sourcePanel={AgentPanel && (
          <ErrorBoundary
            where="sourceAgentPanel"
            diagnostics={props.diagnostics}
            controls={props.hostControls}
            s={s}
          >
            <AgentPanel session={provider.openScope} />
          </ErrorBoundary>
        )}
        s={s}
      />
      <ShareLinkDialog example={props.visiting !== undefined} answer={parts.share.answer} onCopy={parts.share.copy} onClose={parts.share.close} onSaveCopy={() => parts.commands.bus.send({ type: 'export' })} {...(props.provider?.sayings?.labelKey ? { place: sourceLabel(parts.source, s, undefined, props.provider.sayings.labelKey) } : {})} s={s} />
    </>
  )
}
