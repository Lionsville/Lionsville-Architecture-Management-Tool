// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
/**
 * The host owns undo, and owns the document.
 *
 * This application keeps one stack over everything — a node move, a diagram
 * rename, a decision's status — and the editor is a view onto the model the
 * host holds (ADR-0002). Three things follow, and none of them is visible from
 * outside until one is broken: the editor keeps no stack, it keeps no second
 * copy of the document, and one gesture is one command.
 *
 * The stack itself is the session's, and `app/useModelSession.test.tsx` is
 * where it is pinned. What is here is only the editor's half of the bargain.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { laidOut } from '../model/testFixtures';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useEditorState } from './useEditorState';
import { renderEditorState, useEditorHost, hostedProps } from './testing/editorHost';
import type { DesignModel } from '../model/types';
import type { SolutionDesignEditorProps } from './props';

afterEach(() => cleanup());

function model(elementName = 'Billing'): DesignModel {
  return {
    name: 'Landscape',
    diagrams: [laidOut({ id: 'd1', kind: 'layer7', name: 'L7', placements: [{ id: 'billing', x: 0, y: 0 }] })],
    elements: [{
      id: 'billing', kind: 'application', name: elementName,
      lifecycle: 'live', isManaged: true, aspects: {},
    }],
    relations: [],
  };
}

describe('useEditorState — the host owns the stack', () => {
  it('calls the host rather than a stack of its own, and takes canUndo from it', () => {
    const history = { undo: vi.fn(), redo: vi.fn(), canUndo: true, canRedo: false };
    const props: SolutionDesignEditorProps = {
      document: { model: model(), activeDiagramId: 'd1', onActiveDiagramChange: vi.fn() },
      editing: { history, dispatch: () => undefined },
      diagrams: { onCreateContainer: vi.fn(), onCreateLayer7: vi.fn() },
    };
    const { result } = renderHook(() => useEditorState(props));

    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.undo());
    act(() => result.current.redo());
    expect(history.undo).toHaveBeenCalledOnce();
    expect(history.redo).toHaveBeenCalledOnce();
  });

  it('sends one command per gesture, however many rows it touches', () => {
    const { result, host } = renderEditorState(model());

    act(() => result.current.actions.addElement({ kind: 'application' }));

    expect(host.current.commands).toHaveLength(1);
    // An element and its placement, in one step: undo takes back the whole card.
    const step = host.current.commands[0];
    expect(step.type === 'transaction' && step.commands.map((c) => c.type))
      // Placing something is membership AND geometry (ADR-0012 §6).
      .toEqual(['element.create', 'transaction']);
  });

  it('makes room in a full band in the step that adds to it, and one undo takes both back', () => {
    const { result, host } = renderEditorState(model());
    for (let at = 0; at < 12; at += 1) act(() => result.current.actions.addElement({ kind: 'application', outside: true, zone: 'externalSystems' }));

    expect(host.current.commands).toHaveLength(12);
    const { geometry, members } = result.current.model.diagrams[0];
    expect(geometry?.zones?.externalSystems?.size).toBeGreaterThan(250);
    expect(geometry?.canvas?.width).toBeGreaterThan(1680);
    expect(members).toHaveLength(13);
    const xs = new Set((geometry?.nodes ?? []).filter((node) => node.id !== 'billing').map((node) => node.x));
    expect(xs.size).toBe(2);
    // The one that is not in the band stands where it stood.
    expect(geometry?.nodes.find((node) => node.id === 'billing')).toMatchObject({ x: 0, y: 0 });
  });

  it('draws nothing for a kind a canvas does not hold', () => {
    // A record and a drawing are two acts (ADR-0012 §10), and a sheet is laid
    // out from the tree rather than dragged (§6) — so a function has no place
    // on a board, and asking for one is refused rather than half-done. The
    // palette never offers one; this is the rule behind the rows.
    const { result, host } = renderEditorState(model());

    act(() => result.current.actions.addElement({ kind: 'function' }));
    act(() => result.current.actions.addElement({ kind: 'step' }));
    act(() => result.current.actions.addElement({ kind: 'process' }));

    expect(host.current.commands).toEqual([]);
    // And the one business kind that has always been drawn still is.
    act(() => result.current.actions.addElement({ kind: 'actor' }));
    expect(host.current.commands).toHaveLength(1);
  });

  it('sends nothing at all under readOnly', () => {
    const { result, host } = renderEditorState(model(), { readOnly: true });

    act(() => result.current.actions.addElement({ kind: 'application' }));
    act(() => result.current.actions.updateElement('billing', { name: 'Renamed' }));
    act(() => result.current.actions.movePlacements([{ id: 'billing', x: 9, y: 9 }]));

    expect(host.current.commands).toEqual([]);
    expect(result.current.model.elements[0].name).toBe('Billing');
  });
});

describe('useEditorState — the model moved for a reason of the host’s own', () => {
  it('draws what arrived: there is no local copy left to put the change back', () => {
    const { result, host } = renderEditorState(model());

    act(() => result.current.actions.updateElement('billing', { name: 'Renamed' }));
    expect(result.current.model.elements[0].name).toBe('Renamed');

    // The host undoes it. With two brains this was the hazard — reconciliation
    // read a changed model as "your save came back" and let the local value win.
    act(() => host.current.history.undo());

    expect(result.current.model.elements[0].name).toBe('Billing');
    // And nothing was sent in response: the editor had nothing to re-assert.
    expect(host.current.commands).toHaveLength(1);
  });

  it('keeps the selection across an undo — the document did not change, one step did', () => {
    const { result, host } = renderEditorState(model());

    act(() => result.current.actions.updateElement('billing', { name: 'Renamed' }));
    act(() => result.current.setSelection({ elementIds: ['billing'], connectionIds: [], domainGroups: [] }));
    act(() => host.current.history.undo());

    expect(result.current.selection.elementIds).toEqual(['billing']);
  });

  it('prunes a selection the undo took away', () => {
    const { result, host } = renderEditorState(model());

    act(() => result.current.actions.addElement({ kind: 'application' }));
    const drawn = result.current.selection.elementIds[0];
    expect(drawn).toBeDefined();

    act(() => host.current.history.undo());

    expect(result.current.model.elements.map((e) => e.id)).toEqual(['billing']);
    expect(result.current.selection.elementIds).toEqual([]);
  });
});

describe('useEditorState — the host swaps the document', () => {
  it('takes the incoming document as it stands, and prunes what it named', () => {
    const first = model('First');
    const second: DesignModel = {
      ...model('Second'),
      elements: [],
      diagrams: [laidOut({ id: 'd1', kind: 'layer7', name: 'L7', placements: [] })],
    };
    const view = renderHook(
      (document: DesignModel) => {
        const host = useEditorHost(document);
        return useEditorState(hostedProps(host));
      },
      { initialProps: first },
    );

    act(() => view.result.current.setSelection({
      elementIds: ['billing'], connectionIds: [], domainGroups: [],
    }));
    view.rerender(second);

    expect(view.result.current.model.elements).toHaveLength(0);
    expect(view.result.current.selection.elementIds).toEqual([]);
  });
});
