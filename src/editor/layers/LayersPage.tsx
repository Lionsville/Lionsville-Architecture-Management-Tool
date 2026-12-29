// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The layers of an application's inside and the blocks in them, over the whole of the
 * viewing area where the board was: a table of what each is called, which containers are
 * in it and where it stands, and beside it the same as a picture, to drag them about in.
 * Everything the picture does, the table does with keys.
 *
 * Every change is written as it is made, a step to take back each. The board is laid out
 * by them when this closes (`BoardLayers`), not at each one: nobody can see it here.
 */
import { useEffect, useRef, useState } from 'react';
import { useStrings } from '../../i18n/LanguageContext';
import {
  blockOf, canMove, movedCategory, renamedCategory, withCategory, withContainer, withoutCategory,
  type CategoryMove, type LayerPlan, type LayersDraft,
} from '../../model/categories';
import { Button, IconButton } from '../../widgets/kit/Button';
import { TextInput } from '../../widgets/kit/Field';
import { MenuButton, MoreMenu, type MenuEntry } from '../../widgets/kit/Menu';
import { claimKey, keyClaimed } from '../../widgets/kit/keys';
import { isEditableTarget } from '../isEditableTarget';
import { useUnkept } from '../../widgets/unkept';
import type { StringKey } from '../../i18n/strings';
import type { UnkeptPart } from '../../platform/sourceProvider';
import { LayersPicture } from './LayersPicture';
import '../../widgets/kit/hidden.css';
import './layers.css';

export interface LayersPageProps {
  /** What the application is called. */
  name: string;
  draft: LayersDraft;
  nameOf(id: string): string;
  onChange(draft: LayersDraft): void;
  onClose(): void;
}

/** What stands over the layers and hears an Escape first. */
const OVER_IT = '[data-place-page], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** The field this is, as a source says it cannot keep it. */
const PART: UnkeptPart = 'element.categories';

const MOVES: readonly CategoryMove[] = ['besideAbove', 'besideBelow', 'left', 'right'];
const MOVE_KEYS = {
  up: 'layers.up', down: 'layers.down', besideAbove: 'layers.besideAbove', besideBelow: 'layers.besideBelow', left: 'layers.left', right: 'layers.right',
} as const;

export function LayersPage({ name, draft, nameOf, onChange, onClose }: LayersPageProps) {
  const { t } = useStrings();
  const [adding, setAdding] = useState('');
  const unkept = useUnkept(PART);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  // A row is a new one once it has another name, and what was focused on the old one is gone: back to
  // the page, or Escape and Tab would start from the top of the window.
  useEffect(() => { if (document.activeElement === document.body) title.current?.focus(); }, [draft]);
  // From outside it too — the view's bar, the panel beside it — for the page is what is up. A field
  // written in keeps its key, and so does anything over this: a menu, a dialog, a page.
  const page = useRef<HTMLElement>(null);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || keyClaimed(event) || isEditableTarget(event.target) || document.querySelector(OVER_IT)) return;
      if (event.target instanceof Node && page.current?.contains(event.target)) return;
      claimKey(event);
      latestClose.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const add = () => { onChange(withCategory(draft, adding)); setAdding(''); };
  const row = (category: string, layer: LayerPlan) => <CategoryRow key={category} category={category} draft={draft} layer={layer} onChange={onChange} nameOf={nameOf} />;
  return (
    <section
      ref={page} className="lv-layers" aria-labelledby="lv-layers-title" data-testid="layers-page"
      // An Escape in one of its menus is the menu's: that one is drawn elsewhere and only bubbles here.
      onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) { claimKey(event); onClose(); } }}
    >
      <header className="lv-layers__head">
        <div>
          <h2 className="lv-layers__title" id="lv-layers-title" ref={title} tabIndex={-1}>{t('layers.title', { name })}</h2>
          <p className="lv-layers__says">{t('layers.says')}</p>
        </div>
        <Button variant="primary" onClick={onClose} data-testid="layers-close">{t('common.close')}</Button>
      </header>
      {unkept !== undefined ? <p className="lv-layers__unkept" data-testid="layers-unkept">{t(unkept as StringKey)}</p> : <div className="lv-layers__body">
        <LayersPicture draft={draft} onChange={onChange} nameOf={nameOf} />
        <div className="lv-layers__list">
          <table className="lv-layers__table">
            <thead>
              <tr><th scope="col">{t('layers.name')}</th><th scope="col">{t('layers.containers')}</th><th scope="col">{t('layers.where')}</th><th scope="col"><span className="kit-hidden">{t('layers.change')}</span></th></tr>
            </thead>
            <tbody>
              {draft.layers.flatMap((layer) => [row(layer.name, layer), ...layer.blocks.filter((block) => block.name).map((block) => row(block.category, layer))])}
            </tbody>
          </table>
          <div className="lv-layers__add">
            <TextInput
              value={adding} aria-label={t('layers.newName')} placeholder={t('layers.newName')} data-testid="layers-new"
              onChange={(event) => setAdding(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }}
            />
            <Button onClick={add} disabled={adding.trim() === ''} data-testid="layers-add">{t('layers.add')}</Button>
          </div>
        </div>
      </div>}
    </section>
  );
}

type RowProps = {
  /** A layer or a block; empty for the containers that say none. */
  category: string;
  layer: LayerPlan;
  draft: LayersDraft;
  onChange(draft: LayersDraft): void;
  nameOf(id: string): string;
};

function CategoryRow({ category, layer, draft, onChange, nameOf }: RowProps) {
  const { t } = useStrings();
  const block = blockOf(category);
  const said = [...draft.said].filter(([, one]) => (one ?? '') === category).map(([id]) => id).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const name = block ?? category;
  const move = (to: CategoryMove) => onChange(movedCategory(draft, category, to));
  const items: MenuEntry[] = [
    ...MOVES.filter((to) => canMove(draft, category, to)).map((to) => ({ label: t(MOVE_KEYS[to]), onSelect: () => move(to) })),
    ...(block ? [] : [{ label: t('layers.addBlock'), onSelect: () => onChange(withCategory(draft, freeName(t('layers.block'), layer), category)) }]),
    { label: t(block ? 'layers.removeBlock' : 'layers.remove'), onSelect: () => onChange(withoutCategory(draft, category)), final: true },
  ];
  return (
    <tr data-block={block ? true : undefined} data-testid={`layers-row-${category}`}>
      <th scope="row">
        {category ? <NameField key={category} name={name} label={t('layers.nameOf', { name })} onName={(typed) => onChange(renamedCategory(draft, category, typed))} /> : <span className="lv-layers__none">{t('layers.none')}</span>}
      </th>
      <td>
        <div className="lv-layers__chips">
          {said.map((id) => (
            <MenuButton
              key={id} size="small" label={nameOf(id)} menuLabel={t('layers.moveTo', { name: nameOf(id) })}
              items={homes(draft, t('layers.none')).map((home) => ({ label: home.label, radio: true, checked: home.category === category, onSelect: () => onChange(withContainer(draft, id, home.category || undefined)) }))}
            />
          ))}
          {said.length === 0 && !(layer.blocks.length > 0 && !block) && <span className="lv-layers__none">{t('layers.empty')}</span>}
        </div>
      </td>
      <td>{category && <Where draft={draft} category={category} layer={layer} />}</td>
      <td className="lv-layers__acts">
        {category && (
          <>
            {(['up', 'down'] as const).map((to) => (
              <IconButton key={to} size="small" label={t(to === 'up' ? 'layers.upOf' : 'layers.downOf', { name })} disabled={!canMove(draft, category, to)} onClick={() => move(to)}>
                <span aria-hidden="true">{to === 'up' ? '↑' : '↓'}</span>
              </IconButton>
            ))}
            <MoreMenu size="small" label={t('layers.moreOf', { name })} items={items} />
          </>
        )}
      </td>
    </tr>
  );
}

/** Every place a container can be put: each layer, each block, and none. */
function homes(draft: LayersDraft, none: string): { category: string; label: string }[] {
  return [
    ...draft.layers.filter((layer) => layer.name).flatMap((layer) => [
      { category: layer.name, label: layer.name },
      ...layer.blocks.flatMap((block) => (block.name ? [{ category: block.category, label: block.category }] : [])),
    ]),
    { category: '', label: none },
  ];
}

function freeName(word: string, layer: LayerPlan): string {
  const taken = new Set(layer.blocks.map((block) => block.name));
  for (let at = 1; ; at += 1) {
    const name = `${word} ${at}`;
    if (!taken.has(name)) return name;
  }
}

/** The row it is in, and what it is beside there. */
function Where({ draft, category, layer }: Pick<RowProps, 'draft' | 'category' | 'layer'>) {
  const { t } = useStrings();
  const items = blockOf(category) ? layer.blocks.map((block) => ({ id: block.category, name: block.name, row: block.row })) : draft.layers.map((one) => ({ id: one.name, name: one.name, row: one.row }));
  const own = items.find((item) => item.id === category);
  const beside = items.filter((item) => item.row === own?.row && item !== own).flatMap((item) => item.name || []);
  return <span>{beside.length > 0 ? t('layers.rowBeside', { row: (own?.row ?? 0) + 1, names: beside.join(', ') }) : t('layers.row', { row: (own?.row ?? 0) + 1 })}</span>;
}

/** Written when it is left or Enter is pressed; an empty one is the name it had. */
function NameField({ name, label, onName }: { name: string; label: string; onName(typed: string): void }) {
  const [typed, setTyped] = useState(name);
  const commit = () => { if (typed.trim() && typed.trim() !== name) onName(typed); else setTyped(name); };
  return (
    <TextInput
      value={typed} aria-label={label} onChange={(event) => setTyped(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }}
    />
  );
}
