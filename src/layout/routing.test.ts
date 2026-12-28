// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import type { PlacedNode } from '../model/types';
import { laidOut } from '../model/testFixtures';
import { placedNodes } from '../model/placement';
import type {
  DesignConnection,
  Relation,
  DesignDiagram,
  DesignElement,
  DesignModel,
  Point,
  Rect,
} from '../model/types';
import { LABEL_GAP, LABEL_MARGIN, labelRect, labelSpotFor, type LabelSurroundings } from './routing';
import { edgeLabelSize } from './edgeLabelSize';
import { rectIntersectsRect } from './geometry';
import { routeDiagramEdges } from './routeOnly';

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

describe('labelSpotFor', () => {
  const size = { width: 60, height: 18 };
  const level: Point[] = [{ x: 0, y: 0 }, { x: 400, y: 0 }];
  const spot = (line: Point[], around: Partial<LabelSurroundings> = {}) =>
    labelSpotFor(size, line, { boxes: [], groups: [], labels: [], lines: [], ...around });

  it('takes the middle of a line with nothing about it', () => {
    expect(spot(level)).toEqual({ x: 200, y: 0 });
  });

  it('lies on the line, clear of a label, a box or a group in the middle', () => {
    const taken = rect(180, -20, 40, 40);
    for (const [kind, gap] of [['labels', LABEL_GAP], ['boxes', LABEL_MARGIN], ['groups', LABEL_MARGIN]] as const) {
      const at = spot(level, { [kind]: [taken] })!;
      expect(at.y).toBe(0);
      expect(rectIntersectsRect(labelRect(at, size), taken, gap - 1), kind).toBe(false);
    }
  });

  it('takes a run long enough to carry it over a nearer one that is not', () => {
    // The middle of the line is on the short upright step; the label belongs on a level run.
    const stepped: Point[] = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 30 }, { x: 400, y: 30 }];
    const at = spot(stepped)!;
    expect([0, 30]).toContain(at.y);
    expect(at.x + 30 <= 200 || at.x - 30 >= 200).toBe(true);
  });

  it('keeps off the other lines where it can, and between two lanes needs no more room than they leave', () => {
    const crossing: Point[] = [{ x: 200, y: -100 }, { x: 200, y: 100 }];
    const at = spot(level, { lines: [crossing] })!;
    expect(Math.abs(at.x - 200)).toBeGreaterThanOrEqual(30);
    const lanes: Point[][] = [-14, 14].map((y) => [{ x: 0, y }, { x: 400, y }]);
    expect(spot(level, { lines: lanes })).toEqual({ x: 200, y: 0 });
  });

  it('gives the least bad spot rather than none when nothing is free', () => {
    const everything = rect(-500, -500, 2000, 2000);
    expect(spot(level, { labels: [everything], boxes: [everything] })).toBeDefined();
  });

  it('has none for a line of no length', () => {
    expect(spot([{ x: 5, y: 5 }, { x: 5, y: 5 }])).toBeUndefined();
  });
});

/**
 * Lanes are 14 px apart and a label is 18 high, or 34 with its protocol, so the labels
 * of a bundle cannot stand side by side. Nothing is moved apart for them: each finds a
 * place along its own line.
 */
describe('the labels of lines in one bundle', () => {
  const LABELS: Pick<DesignConnection, 'label' | 'protocol'>[] = [
    { label: 'places orders' },
    { label: 'imports marketplace orders' },
    { label: 'syncs orders & stock', protocol: 'HTTPS' },
    { label: 'reads customer master data' },
  ];

  /** Four labelled left-to-right lines whose straight runs all cross one tall box, so they share the ways round it. */
  function bundled(): { model: DesignModel; diagram: DesignDiagram } {
    const elt = (id: string): DesignElement => ({
      id,
      kind: 'actor',
      name: id,
      lifecycle: 'live',
      isManaged: true,
      aspects: {},
    });
    const elements: DesignElement[] = [{ ...elt('blocker'), kind: 'application' }];
    const placements: PlacedNode[] = [
      { id: 'blocker', zone: 'landscape', x: 450, y: 250, width: 120, height: 400 },
    ];
    const connections: Relation[] = [];
    for (let i = 0; i < LABELS.length; i++) {
      elements.push(elt(`s${i}`), elt(`t${i}`));
      placements.push(
        { id: `s${i}`, zone: 'landscape', x: 0, y: 300 + i * 80 },
        { id: `t${i}`, zone: 'landscape', x: 1000, y: 300 + i * 80 },
      );
      connections.push({
        type: 'flow',
        id: `e${i}`,
        sourceId: `s${i}`,
        targetId: `t${i}`,
        isBidirectional: false,
        ...LABELS[i],
      });
    }
    const diagram: DesignDiagram = laidOut({ id: 'd1', kind: 'layer7', name: 'L7', placements });
    return { model: { name: 'ACME', elements, relations: connections, diagrams: [diagram] }, diagram };
  }

  const pinsOf = async ({ model, diagram }: ReturnType<typeof bundled>) =>
    new Map(((await routeDiagramEdges(model, diagram)).edgeRoutes ?? []).map((r) => [r.relationId, r.labelPosition]));

  it('all find a place, and none on another', async () => {
    const board = bundled();
    const pins = await pinsOf(board);
    const chips = board.model.relations.map((c) => {
      const at = pins.get(c.id);
      expect(at, `${c.id} has no place`).toBeDefined();
      return { id: c.id, rect: labelRect(at!, edgeLabelSize(c)!) };
    });
    for (let i = 0; i < chips.length; i++) {
      for (let j = i + 1; j < chips.length; j++) {
        expect(rectIntersectsRect(chips[i].rect, chips[j].rect), `${chips[i].id} and ${chips[j].id} overlap`).toBe(false);
      }
    }
  });

  it('are the same whatever order the model lists its lines in', async () => {
    const other = bundled();
    other.model.relations.reverse();
    other.model.elements.reverse();
    placedNodes(other.diagram).reverse();
    expect(Object.fromEntries(await pinsOf(other))).toEqual(Object.fromEntries(await pinsOf(bundled())));
  });
});
