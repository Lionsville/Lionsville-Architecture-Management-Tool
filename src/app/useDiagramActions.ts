// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Creating, renaming, duplicating and deleting diagrams.
 *
 * Everything the editor's tab bar and tab menu ask of the shell. Each one is a
 * command now (ADR-0002), so each one is also an undo step; what lives here is
 * the order of operations, the message, and which dialog belongs to it.
 */
import { useCallback, useState } from 'react'
import type { Translate } from '../i18n'
import type { DesignDiagram, DiagramSettings } from '../model'
import { duplicateDiagram, toDiagram, transaction } from '../model'
import { findContainerDiagram, removeContainerDiagram, seedContainerDiagram } from '../model/containerDiagram'
import { claimKey, idsIn } from '../model/keys'
import type { ModelSession } from './useModelSession'
import type { Notify } from './useToasts'

/** Fresh ids come from outside: a clock inside a function makes it untestable. */
export type { MakeId } from '../model/keys'
import type { MakeId } from '../model/keys'

export type DiagramActions = {
  onCreateContainerDiagram: (applicationId: string) => void
  onRenameDiagram: (diagramId: string, name: string) => void
  /** The editor's settings dialog, applied: name, title block, aspect columns. */
  onDiagramSettingsChange: (diagramId: string, settings: DiagramSettings) => void
  onDuplicateDiagram: (diagramId: string, asOf?: string) => void

  /** The new landscape: its name is asked for in a dialog. */
  onCreateLayer7Diagram: () => void
  newDiagramName: string | null
  setNewDiagramName: (name: string | null) => void
  confirmNewDiagram: () => void

  /** Deleting: a request from the editor, confirmed here first. */
  requestDeleteDiagram: (diagramId: string) => void
  diagramToDelete: DesignDiagram | undefined
  cancelDeleteDiagram: () => void
  confirmDeleteDiagram: () => void
}

export function useDiagramActions(deps: {
  session: ModelSession
  notify: Notify
  s: Translate
  makeId: MakeId
}): DiagramActions {
  const { session, notify, s, makeId } = deps

  const onCreateContainerDiagram = useCallback((applicationId: string) => {
    const m = session.current()
    const existing = findContainerDiagram(m, applicationId)
    if (existing) { session.setActiveDiagramId(existing.id); return }
    const diagram = seedContainerDiagram(m, applicationId, {
      id: makeId('cd'),
      name: (name) => s(m.elements.find((one) => one.id === applicationId)?.kind === 'component' ? 'shell.componentDiagram' : 'shell.containerDiagram', { name }),
    })
    if (!diagram) return
    // `needsLayout` came with the seed: the editor lays the new tab out once,
    // on open, and clears the flag itself.
    session.dispatch(
      { type: 'diagram.create', diagram: toDiagram(diagram) },
      { activeDiagramId: diagram.id },
    )
  }, [session, s, makeId])

  // The editor asks for the new name itself (a dialog with the current name
  // preselected) and delivers it here.
  const onRenameDiagram = useCallback((diagramId: string, name: string) => {
    session.dispatch({ type: 'diagram.rename', id: diagramId, name })
  }, [session])

  const onDiagramSettingsChange = useCallback((diagramId: string, settings: DiagramSettings) => {
    session.dispatch({ type: 'diagram.settings', id: diagramId, settings })
  }, [session])

  const onDuplicateDiagram = useCallback((diagramId: string, asOf?: string) => {
    const source = session.indexed().diagrams[diagramId]
    if (!source) return
    const id = makeId(source.kind === 'layer7' ? 'l7' : 'cd')
    const copy = duplicateDiagram(
      session.indexed(), diagramId, id, (name) => s('shell.copyOf', { name }))
    // The date rides in the same transaction as the copy (ADR-0009), so the
    // pair is one undo step and one Activity line: nobody ends up with a
    // duplicate they then have to remember to date.
    const command = copy && asOf
      ? transaction([copy, { type: 'diagram.update', id, patch: { asOf } }])
      : copy
    if (!command || !session.dispatch(command, { activeDiagramId: id })) return
    notify(s('shell.duplicated', { name: source.name }), 'success')
  }, [session, notify, s, makeId])

  const [newDiagramName, setNewDiagramName] = useState<string | null>(null)
  const onCreateLayer7Diagram = useCallback(() => {
    setNewDiagramName(s('common.newDiagram'))
  }, [session, s])

  const confirmNewDiagram = useCallback(() => {
    const name = (newDiagramName ?? '').trim()
    if (!name) return
    setNewDiagramName(null)
    const m = session.current()
    const diagram: DesignDiagram = {
      id: makeId('l7'), kind: 'layer7', name, members: [], geometry: { nodes: [] },
      // Copied, not referenced: this landscape's columns are now its own, and
      // changing the project's default later must not silently rewrite them.
      // Absent when the project has no default, which leaves the standard five.
      ...(m.defaultAspectConfig ? { aspectConfig: [...m.defaultAspectConfig] } : {}),
    }
    session.dispatch(
      { type: 'diagram.create', diagram: toDiagram(diagram) },
      { activeDiagramId: diagram.id },
    )
  }, [newDiagramName, session, makeId])

  const [deleteId, setDeleteId] = useState<string | null>(null)
  const diagramToDelete = deleteId
    ? session.model.diagrams.find((d) => d.id === deleteId)
    : undefined

  const cancelDeleteDiagram = useCallback(() => setDeleteId(null), [])

  const confirmDeleteDiagram = useCallback(() => {
    const id = deleteId
    setDeleteId(null)
    if (!id) return
    const target = session.indexed().diagrams[id]
    if (!target) return
    // A container view is the DETAIL of an application, not the application:
    // its containers go with it and the interfaces they carried are written on
    // the landscape first (`model/containerDiagram.ts`) — the same step the
    // boards table takes, so the application stands afterwards with nothing
    // inside it and can be deleted like any other. A landscape is the plain
    // drop, the last one too: a scope may keep only its records.
    const current = session.current()
    const taken = new Set(idsIn(current))
    const command = removeContainerDiagram(current, id, () => claimKey('interface', taken))
      ?? { type: 'diagram.delete' as const, id }
    if (!session.dispatch(command)) return
    const step = session.history().at(-1)?.stepId
    // The active diagram gone? Then on to the first one that remains. With
    // none left the scope stays open on its empty place, still naming the
    // view that went, so ⌘Z puts it back on screen as well as in the model.
    if (session.currentActiveId() === id) {
      const left = session.indexed()
      session.setActiveDiagramId(left.order.diagrams[0] ?? id)
    }
    // The toast's Undo is this step, and only while it is still the newest: under a later one, ⌘Z would take back that one first.
    notify(s('common.deleted', { name: target.name }), 'success', {
      undo: { onPress: () => { if (session.history().at(-1)?.stepId === step) session.undo(); else notify(s('shell.undoPassed'), 'info') } },
    })
  }, [deleteId, session, notify, s])

  return {
    onCreateContainerDiagram, onRenameDiagram, onDiagramSettingsChange, onDuplicateDiagram,
    onCreateLayer7Diagram, newDiagramName, setNewDiagramName, confirmNewDiagram,
    requestDeleteDiagram: setDeleteId, diagramToDelete,
    cancelDeleteDiagram, confirmDeleteDiagram,
  }
}
