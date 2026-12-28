// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the active board SHOWS, as distinct from what it stores: the day it
 * is looked at (ADR-0027), whether a container view draws its deployment
 * boxes, and what a landscape is coloured by (ADR-0013, ADR-0020). A reader
 * may change each of these on a view they may not write, so each is held
 * here per diagram and wins over the stored answer; the write that keeps it
 * is the session's to refuse.
 */
import { useMemo, useState } from 'react';
import type { Theme } from '@mui/material/styles';
import type { DesignDiagram, DesignModel, ElementId } from '../model/types';
import type { PlatformTree } from '../model/deployment';
import { overlayBands, type ColourBy } from '../model/overlay';
import { today } from '../model/lifecycle';
import { overlayIndex, overlayInk, overlayTint, type OverlayMark } from './theme/overlayColors';
import { usePersonNames } from '../people/ui/names';
import { shownAsOf, type ShownDays } from './useShownDays';
import type { EditorActions } from './useEditorState';

/** Whether a board draws its deployment boxes: the reader's flip, else the stored answer, else no: mixed levels are asked for. */
export function shownDeployment(diagram: DesignDiagram | undefined, held: Readonly<Record<string, boolean>>): boolean {
  if (diagram === undefined) return false;
  return held[diagram.id] ?? diagram.showDeployment ?? false;
}

/** What a landscape is coloured by: the reader's choice — `none` included — else the stored one. */
export function shownColourBy(
  diagram: DesignDiagram | undefined,
  held: Readonly<Record<string, ColourBy | 'none'>>,
): ColourBy | undefined {
  const chosen = diagram === undefined ? undefined : held[diagram.id];
  // A board's own words only: a sheet keeps questions of its own in this field (`business/lens`).
  return chosen === 'none' ? undefined : chosen ?? (diagram?.colourBy as ColourBy | undefined);
}

const NONE: ReadonlySet<string> = new Set();

export function useBoardView(args: {
  model: DesignModel;
  diagram: DesignDiagram | undefined;
  /** The day a person is looking at: the host's when it has one, so its scrubber and this bar move one thing. */
  viewing: ShownDays;
  platformTree: PlatformTree | undefined;
  theme: Theme;
  actions: Pick<EditorActions, 'setShowDeployment' | 'setColourBy'>;
}) {
  const { diagram, actions } = args;
  const shown = useShownDiagram(diagram, args.viewing);
  const [deploymentShown, setDeploymentShown] = useState<Record<string, boolean>>({});
  const showDeployment = shownDeployment(diagram, deploymentShown);
  const [colourShown, setColourShown] = useState<Record<string, ColourBy | 'none'>>({});
  const colourBy = shownColourBy(diagram, colourShown);
  const overlay = useOverlay(args.model, shown.shownDiagram, colourBy, args.platformTree, args.theme);

  // Read as a schematic or in detail (ADR-0053): this reader's, in this window, and nothing about the view.
  const [schematics, setSchematics] = useState<ReadonlySet<string>>(NONE);
  const schematic = diagram !== undefined && schematics.has(diagram.id);
  const readAs = (reading: 'detailed' | 'schematic') => {
    if (!diagram) return;
    setSchematics((held) => new Set(reading === 'schematic' ? [...held, diagram.id] : [...held].filter((id) => id !== diagram.id)));
  };

  const toggleDeployment = () => {
    if (!diagram) return;
    const next = !showDeployment;
    setDeploymentShown((held) => ({ ...held, [diagram.id]: next }));
    actions.setShowDeployment(next);
  };
  const chooseColourBy = (by: ColourBy | undefined) => {
    if (!diagram) return;
    setColourShown((kept) => {
      // Back on what the view keeps, it is no longer a lens of this reader's.
      if (by === diagram.colourBy) {
        const { [diagram.id]: _gone, ...rest } = kept;
        return rest;
      }
      return { ...kept, [diagram.id]: by ?? 'none' };
    });
  };
  // Reading writes nothing (ADR-0027, amended): the lens is this reader's, in
  // this window, until they say *Keep with the view*, and that is the one write.
  const lensIsOwn = diagram !== undefined && diagram.id in colourShown;
  const keepLens = () => {
    if (!diagram || !lensIsOwn) return;
    actions.setColourBy(colourBy);
    setColourShown(({ [diagram.id]: _kept, ...rest }) => rest);
  };
  return { ...shown, schematic, readAs, showDeployment, toggleDeployment, colourBy, chooseColourBy, lensIsOwn, keepLens, ...overlay };
}

export type BoardView = ReturnType<typeof useBoardView>;

/**
 * The day a person is looking at, which is not a write (ADR-0027). The
 * host's when it has one; the editor's own otherwise. `shownDiagram` is the
 * board with that day on it, and is what anything that DRAWS is handed — a
 * write is always built from the model's diagram, so the look cannot leak
 * into one.
 */
function useShownDiagram(diagram: DesignDiagram | undefined, viewing: ShownDays) {
  const lookingAt = diagram ? shownAsOf(diagram, viewing.days) : undefined;
  const shownDiagram = useMemo(() => {
    if (!diagram || lookingAt === diagram.asOf) return diagram;
    return { ...diagram, asOf: lookingAt };
  }, [diagram, lookingAt]);
  return { viewing, lookingAt, shownDiagram };
}

/**
 * The landscape coloured by what its applications stand on (ADR-0013), or
 * by what their records say (3.7.0): the bands, what each card wears — one
 * mark per band, so two cards in one band share the object and a card stays
 * out of a re-render while its band stands — the cards faded rather than
 * washed, and what the one-thing overlay may ask about (ADR-0020) — this
 * scope's platforms and offerings, a shared one with a stand-in here among
 * them. The owner bands read through the register (ADR-0036 §8), so a
 * picked person is a name and not an id.
 */
function useOverlay(
  model: DesignModel,
  shownDiagram: DesignDiagram | undefined,
  colourBy: ColourBy | undefined,
  platformTree: PlatformTree | undefined,
  theme: Theme,
) {
  const names = usePersonNames();
  const overlay = useMemo(
    () => (shownDiagram
      ? overlayBands(model, shownDiagram, colourBy, shownDiagram.asOf ?? today(), platformTree, { owner: (ref) => names.text(ref) })
      : []),
    [model, shownDiagram, colourBy, platformTree, names],
  );
  const overlayMarks = useMemo(() => {
    const marks = new Map<ElementId, OverlayMark>();
    for (const band of overlay) {
      if (band.faded) continue;
      const ink = overlayInk(theme, band);
      const mark: OverlayMark = { tint: overlayTint(theme, band), ink, on: theme.palette.getContrastText(ink), index: overlayIndex(band) };
      for (const id of band.memberIds) marks.set(id, mark);
    }
    return marks;
  }, [overlay, theme]);
  const overlayFaded = useMemo(
    () => new Set<ElementId>(overlay.filter((band) => band.faded).flatMap((band) => band.memberIds)),
    [overlay],
  );
  const overlayCandidates = useMemo(
    () => model.elements
      .filter((element) => element.kind === 'platform' || element.kind === 'platformService')
      .map((element) => ({ id: element.id, name: element.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [model.elements],
  );
  return { overlay, overlayMarks, overlayFaded, overlayCandidates };
}
