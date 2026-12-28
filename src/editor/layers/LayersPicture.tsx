// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The layers as they will stand, to drag about: a layer beside, over or under another,
 * a block in its layer, and a container into either. For the pointer only, and hidden
 * from a screen reader, since the table beside it says and does all of it.
 */
import { useState } from 'react';
import type { DragEvent } from 'react';
import { asCategory, blockOf, layerOf, placedCategory, withContainer, type BlockPlan, type LayerPlan, type LayersDraft } from '../../model/categories';
import { useStrings } from '../../i18n/LanguageContext';

type Side = 'left' | 'right' | 'over' | 'under';
type Held = { category: string } | { container: string };
/** What the pointer is over: a container goes into it, and one of its own kind stands on a side of it. */
type Over = { category: string; side?: Side };

/** The outer quarter at either end is beside it; between them, the upper half is over it and the lower under. */
function sideOf(event: DragEvent<HTMLElement>): Side {
  const box = event.currentTarget.getBoundingClientRect();
  const x = (event.clientX - box.x) / Math.max(1, box.width);
  if (x < 0.25) return 'left';
  if (x > 0.75) return 'right';
  return event.clientY - box.y < box.height / 2 ? 'over' : 'under';
}

export function LayersPicture({ draft, onChange, nameOf }: { draft: LayersDraft; onChange(draft: LayersDraft): void; nameOf(id: string): string }) {
  const { t } = useStrings();
  const [held, setHeld] = useState<Held>();
  const [over, setOver] = useState<Over>();
  const done = () => { setHeld(undefined); setOver(undefined); };

  /** Where what is held would go on this one, or nothing where it has no place there. */
  const landing = (category: string, event: DragEvent<HTMLElement>): Over | undefined => {
    if (!held) return undefined;
    if ('container' in held) return { category };
    const kin = Boolean(blockOf(held.category)) === Boolean(blockOf(category)) && (!blockOf(category) || layerOf(held.category) === layerOf(category));
    return kin && category !== '' && category !== held.category ? { category, side: sideOf(event) } : undefined;
  };
  const target = (category: string) => ({
    'data-over': over?.category === category ? over.side ?? 'in' : undefined,
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const at = landing(category, event);
      // A block over a block of another layer is over that layer, which asks next.
      if (!at) return;
      event.preventDefault();
      event.stopPropagation();
      if (over?.category !== at.category || over.side !== at.side) setOver(at);
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const at = landing(category, event);
      if (!at || !held) return;
      event.preventDefault();
      event.stopPropagation();
      onChange('container' in held ? withContainer(draft, held.container, category || undefined) : placedCategory(draft, held.category, category, at.side ?? 'under'));
      done();
    },
  });
  const drag = (what: Held) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.stopPropagation();
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', 'category' in what ? what.category : what.container);
      setHeld(what);
    },
    onDragEnd: done,
  });
  const chips = (category: string) => (
    <div className="lv-layers-pic__parts">
      {[...draft.said].filter(([, one]) => asCategory(one ?? '') === category).map(([id]) => <span key={id} className="lv-layers-pic__part" {...drag({ container: id })}>{nameOf(id)}</span>)}
    </div>
  );
  const block = (one: BlockPlan) => (
    <div key={one.category} className="lv-layers-pic__block" data-testid={`layers-pic-${one.category}`} {...(one.name ? { ...drag({ category: one.category }), ...target(one.category) } : {})}>
      {one.name && <div className="lv-layers-pic__name">{one.name}</div>}
      {chips(one.category)}
    </div>
  );
  return (
    <div className="lv-layers-pic" aria-hidden="true" data-testid="layers-picture">
      {rowsOf(draft.layers).map((row) => (
        <div key={row[0].row} className="lv-layers-pic__row">
          {row.map((layer: LayerPlan) => (
            <div key={layer.name} className="lv-layers-pic__layer" data-none={layer.name ? undefined : true} data-testid={`layers-pic-${layer.name}`} {...(layer.name ? drag({ category: layer.name }) : {})} {...target(layer.name)}>
              <div className="lv-layers-pic__name">{layer.name || t('layers.none')}</div>
              {layer.blocks.length > 0 ? rowsOf(layer.blocks).map((blocks) => <div key={blocks[0].row} className="lv-layers-pic__row">{blocks.map(block)}</div>) : chips(layer.name)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function rowsOf<T extends { row: number }>(items: readonly T[]): T[][] {
  return [...new Set(items.map((item) => item.row))].map((row) => items.filter((item) => item.row === row));
}
