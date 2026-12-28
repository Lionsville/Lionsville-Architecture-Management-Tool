// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeFindings } from '../../app/testing/axe';
import { draftOf, layersCommand, placesOf, type LayersDraft } from '../../model/categories';
import type { DesignElement, DesignModel } from '../../model/types';
import { useState } from 'react';
import { UnkeptContext } from '../../widgets/unkept';
import { LayersPage } from './LayersPage';

afterEach(cleanup);

const element = (id: string, extra: Partial<DesignElement> = {}): DesignElement =>
  ({ id, kind: 'component', name: id, parentId: 'shop', lifecycle: 'live', isManaged: true, aspects: {}, ...extra });
const shop = element('shop', { kind: 'application', name: 'Shop', parentId: undefined });
const model: DesignModel = {
  name: 'ACME', relations: [], diagrams: [],
  elements: [shop, element('rest', { category: 'API' }), element('stream', { category: 'Events' }), element('lake', { category: 'Data > Raw' }), element('odd')],
};

function open() {
  const onClose = vi.fn();
  let now = draftOf(shop, model.elements);
  const names = new Map(model.elements.map((one) => [one.id, one.name]));
  // The page over a model that takes every change, as the editor's does.
  function Held() {
    const [draft, setDraft] = useState<LayersDraft>(now);
    now = draft;
    return <LayersPage name="Shop" draft={draft} nameOf={(id) => names.get(id) ?? id} onChange={setDraft} onClose={onClose} />;
  }
  render(<Held />);
  return { onClose, draft: () => now };
}
const row = (category: string) => within(screen.getByTestId(`layers-row-${category}`));
const choose = (category: string, name: RegExp) => {
  fireEvent.click(row(category).getByRole('button', { name: /^More for/ }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
};

describe('LayersPage', () => {
  it('lists the layers its containers name, a row each, with what is in them', async () => {
    open();
    expect(screen.getByRole('region', { name: 'Layers of Shop' })).toBeTruthy();
    expect(row('API').getByText('Row 1')).toBeTruthy();
    expect(row('Data > Raw').getByRole('button', { name: /lake/ })).toBeTruthy();
    expect(row('').getByRole('button', { name: /odd/ })).toBeTruthy();
    expect(await axeFindings()).toEqual([]);
  });

  it('puts a layer beside another by its menu, at once', () => {
    const { draft: now } = open();
    choose('Data', /beside the row above/);
    expect(row('Data').getByText('Row 1, beside API')).toBeTruthy();
    const draft = now();
    expect(placesOf(draft.layers).filter((place) => !place.name.includes('>'))).toEqual([{ name: 'API', row: 0 }, { name: 'Data', row: 0 }, { name: 'Events', row: 1 }]);
  });

  it('adds, renames and removes one, and moves a container', () => {
    const { draft: now } = open();
    fireEvent.change(screen.getByTestId('layers-new'), { target: { value: 'Serving > Search' } });
    fireEvent.click(screen.getByTestId('layers-add'));
    const name = row('API').getByRole('textbox', { name: 'Name of API' });
    fireEvent.change(name, { target: { value: 'REST' } });
    fireEvent.blur(name);
    choose('Events', /Remove layer/);
    fireEvent.click(row('').getByRole('button', { name: /odd/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Serving > Search' }));
    const draft = now();
    expect(Object.fromEntries(draft.said)).toEqual({ rest: 'REST', stream: undefined, lake: 'Data > Raw', odd: 'Serving > Search' });
    expect(layersCommand('shop', model.elements, draft)).toMatchObject({ type: 'transaction' });
  });

  it('drags a layer beside another in the picture, and a container into one', () => {
    const { draft: now } = open();
    const dataTransfer = { setData: () => {}, effectAllowed: '' };
    const drop = (from: Element, to: Element, clientX: number) => {
      to.getBoundingClientRect = () => ({ x: 0, y: 0, width: 100, height: 100 } as DOMRect);
      fireEvent.dragStart(from, { dataTransfer });
      const over = new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX, clientY: 80 });
      fireEvent(to, over);
      fireEvent(to, new MouseEvent('drop', { bubbles: true, cancelable: true, clientX, clientY: 80 }));
    };
    drop(screen.getByTestId('layers-pic-Events'), screen.getByTestId('layers-pic-API'), 5);
    drop(within(screen.getByTestId('layers-picture')).getByText('odd'), screen.getByTestId('layers-pic-Events'), 50);
    const draft = now();
    expect(placesOf(draft.layers).slice(0, 2)).toEqual([{ name: 'Events', row: 0 }, { name: 'API', row: 0 }]);
    expect(draft.said.get('odd')).toBe('Events');
  });

  it('is left by Close and by Escape, and an Escape in a menu closes that alone', () => {
    const { onClose } = open();
    fireEvent.click(row('API').getByRole('button', { name: /^More for/ }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('layers-close'));
    fireEvent.keyDown(screen.getByRole('region', { name: 'Layers of Shop', hidden: true }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps the focus in the page once a name is changed with Enter, so Escape still leaves it', () => {
    const { onClose } = open();
    const name = row('API').getByRole('textbox', { name: 'Name of API' });
    name.focus();
    fireEvent.change(name, { target: { value: 'REST' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(screen.getByTestId('layers-page').contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says why in place of the table where the source cannot keep it yet', () => {
    render(
      <UnkeptContext.Provider value={(part) => (part === 'element.categories' ? 'layers.empty' : undefined)}>
        <LayersPage name="Shop" draft={draftOf(shop, model.elements)} nameOf={(id) => id} onChange={() => {}} onClose={() => {}} />
      </UnkeptContext.Provider>,
    );
    expect(screen.getByTestId('layers-unkept').textContent).toBe('None yet');
    expect(screen.queryByRole('table')).toBeNull();
  });
});
