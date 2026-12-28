// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { arrange, type ArrangeInput, type ArrangeLink, type ArrangeOptions, type Arrangement } from '.';
import { covered, framesOf, holds, madeUp, meet, shuffled, tooClose } from './testing/madeUp';

const NORMAL: ArrangeOptions = { direction: 'either', gap: 36 };
const box = (id: string, extra: object = {}) => ({ id, width: 200, height: 120, ...extra });
const links = (spec: string): ArrangeLink[] => spec.split(' ').map((pair) => {
  const [source, target] = pair.split('>');
  return { id: pair, source, target };
});
const spot = (laid: Arrangement, id: string) => laid.boxes.get(id) ?? { x: NaN, y: NaN };
/** The lines as they are drawn at least: straight from box to box. */
const NO_PAD = { top: 0, right: 0, bottom: 0, left: 0 };

const BOARDS: [string, ArrangeInput, ArrangeOptions][] = [
  ['twenty boxes', madeUp(20, 28), NORMAL],
  ['forty-five boxes, down', madeUp(45, 70, 0, 3), { ...NORMAL, direction: 'down' }],
  ['clusters and free boxes', madeUp(45, 70, 8, 9), NORMAL],
  ['clusters across, down inside', madeUp(45, 70, 8, 9), { direction: 'across', within: 'down', gap: 36 }],
  ['compact clusters', madeUp(24, 34, 5, 5), { ...NORMAL, gap: 24 }],
  ['a hundred and fifty in clusters', madeUp(150, 230, 14, 11), { ...NORMAL, gap: 64 }],
];

describe('what every arrangement keeps to', () => {
  it.each(BOARDS)('%s: no box within a gap of another, each inside its cluster, no cluster over another', (_, input, options) => {
    const laid = arrange(input, options);
    const frames = framesOf(input, laid);
    expect(tooClose(frames, options.gap - 1)).toEqual([]);
    expect(tooClose(laid.clusters, options.gap - 1)).toEqual([]);
    for (const { id, cluster } of input.boxes) {
      const frame = frames.get(id)!;
      for (const [name, rect] of laid.clusters) {
        if (name === cluster) expect(holds(rect, frame)).toBe(true);
        else expect(meet(rect, frame)).toBe(false);
      }
      expect(holds({ x: 0, y: 0, width: laid.width, height: laid.height }, frame)).toBe(true);
      expect(Number.isInteger(frame.x) && Number.isInteger(frame.y)).toBe(true);
    }
  });

  it.each(BOARDS)('%s: the same whatever order it is handed in', (_, input, options) => {
    const laid = arrange(input, options);
    const other = arrange({
      boxes: shuffled(input.boxes, 7), links: shuffled(input.links, 8), clusters: shuffled(input.clusters ?? [], 9),
    }, options);
    expect([...other.boxes].sort()).toEqual([...laid.boxes].sort());
    expect([...other.clusters].sort()).toEqual([...laid.clusters].sort());
  });

  it('answers an empty board with nothing', () => {
    expect(arrange({ boxes: [], links: [] }, NORMAL)).toMatchObject({ width: 0, height: 0 });
  });

  it('takes no notice of a link to nothing it was handed, or of a box to itself', () => {
    const boxes = [box('a'), box('b')];
    expect(arrange({ boxes, links: links('a>a a>gone gone>b') }, NORMAL).boxes).toEqual(arrange({ boxes, links: [] }, NORMAL).boxes);
  });
});

describe('the space a drawing takes', () => {
  it('fills a window: most of it covered for its lines, and shaped like one', () => {
    const input = madeUp(45, 70, 0, 3);
    const laid = arrange(input, NORMAL);
    expect(covered(input, laid)).toBeGreaterThan(0.35);
    expect(laid.width / laid.height).toBeGreaterThan(1);
    expect(laid.width / laid.height).toBeLessThan(2.4);
  });

  it('packs boxes with no links in a grid, edges shared', () => {
    const input = { boxes: Array.from({ length: 12 }, (_, index) => box(`b${index}`)), links: [] };
    const laid = arrange(input, NORMAL);
    expect(covered(input, laid)).toBeGreaterThan(0.6);
    expect(new Set([...laid.boxes.values()].map(({ x }) => x)).size * new Set([...laid.boxes.values()].map(({ y }) => y)).size).toBe(12);
  });

  it('keeps the boxes nothing links to together, behind the ones that talk', () => {
    const laid = arrange({ boxes: ['a', 'b', 'c', 'u1', 'u2', 'u3'].map((id) => box(id)), links: links('a>b b>c') }, { ...NORMAL, direction: 'down' });
    const last = Math.max(...['a', 'b', 'c'].map((id) => spot(laid, id).y));
    for (const id of ['u1', 'u2', 'u3']) expect(spot(laid, id).y).toBeGreaterThan(last);
  });

  it('is looser with a larger gap and never tighter than the one asked', () => {
    const input = madeUp(20, 28);
    const [compact, spacious] = [24, 64].map((gap) => arrange(input, { ...NORMAL, direction: 'down', gap }));
    expect(covered(input, spacious)).toBeLessThan(covered(input, compact));
  });
});

describe('the flow', () => {
  it.each(['down', 'across'] as const)('runs a chain %s, in one line', (direction) => {
    const laid = arrange({ boxes: 'abcde'.split('').map((id) => box(id)), links: links('a>b b>c c>d d>e') }, { direction, gap: 36 });
    const [along, across] = direction === 'down' ? ['y', 'x'] as const : ['x', 'y'] as const;
    const spots = 'abcde'.split('').map((id) => spot(laid, id));
    expect(new Set(spots.map((one) => one[across])).size).toBe(1);
    expect(spots.map((one) => one[along])).toEqual([...spots.map((one) => one[along])].sort((a, b) => a - b));
  });

  it('puts what leads to everything first, and draws nothing against the flow that need not be', () => {
    const laid = arrange({ boxes: 'rabcdefg'.split('').map((id) => box(id)), links: links('r>a r>b a>c a>d b>e b>f b>g') }, { direction: 'down', gap: 36 });
    for (const link of links('r>a r>b a>c a>d b>e b>f b>g')) expect(spot(laid, link.source).y).toBeLessThanOrEqual(spot(laid, link.target).y);
    for (const id of 'abcdefg') expect(spot(laid, 'r').y).toBeLessThan(spot(laid, id).y);
  });

  it('lays out a loop all the same', () => {
    const input = { boxes: 'abc'.split('').map((id) => box(id)), links: links('a>b b>c c>a') };
    expect(tooClose(framesOf(input, arrange(input, NORMAL)), 35)).toEqual([]);
  });

  it('stands what talks to one side near that side', () => {
    const input: ArrangeInput = {
      boxes: 'abc'.split('').map((id) => box(id)), links: links('a>b b>c in>a c>out'),
      anchors: [{ id: 'in', edge: 'left' }, { id: 'out', edge: 'right' }],
    };
    const laid = arrange(input, NORMAL);
    expect(spot(laid, 'a').x).toBeLessThan(spot(laid, 'c').x);
  });
});

describe('the gaps', () => {
  it('opens one for the lines that run along it, and no other', () => {
    // Four boxes over four, every line to the far side: they pass between the two rows.
    const top = ['a', 'b', 'c', 'd'];
    const bottom = ['p', 'q', 'r', 's'];
    const clusters = [{ id: 'one', band: '1', padding: NO_PAD }, { id: 'two', band: '2', padding: NO_PAD }];
    const boxes = [...top.map((id) => box(id, { cluster: 'one' })), ...bottom.map((id) => box(id, { cluster: 'two' }))];
    const every = top.flatMap((from) => bottom.map((to) => `${from}>${to}`)).join(' ');
    const gapOf = (spec: string) => {
      const laid = arrange({ boxes, clusters, links: spec ? links(spec) : [] }, { direction: 'down', gap: 36 });
      return spot(laid, 'p').y - spot(laid, 'a').y - 120;
    };
    expect(gapOf(every)).toBeGreaterThanOrEqual(gapOf('') + 3 * 14);
  });

  it('gives a name a little room between two layers that run across, and at most forty pixels', () => {
    const width = (label: number) => arrange({ boxes: [box('a'), box('b')], links: [{ id: 'l', source: 'a', target: 'b', label }] }, { direction: 'across', gap: 36 }).width;
    expect(width(0)).toBe(436);
    expect(width(30)).toBe(454);
    expect(width(240)).toBe(476);
  });
});

describe('what stands before and after', () => {
  const input: ArrangeInput = {
    boxes: [
      box('p1', { side: 'before' }), box('p2', { side: 'before' }), box('x1', { side: 'after' }),
      ...['a', 'b', 'c', 'd'].map((id) => box(id, { cluster: 'app' })),
    ],
    clusters: [{ id: 'app', padding: { top: 56, right: 56, bottom: 56, left: 56 } }],
    links: links('p1>a p2>b a>c b>d d>x1'),
  };

  it('is a row over the rest and a row under it, on the columns of what is between', () => {
    const laid = arrange(input, { ...NORMAL, direction: 'down' });
    const app = laid.clusters.get('app')!;
    for (const id of ['p1', 'p2']) expect(spot(laid, id).y + 120).toBeLessThan(app.y);
    expect(spot(laid, 'x1').y).toBeGreaterThan(app.y + app.height);
    const columns = new Set(['a', 'b', 'c', 'd'].map((id) => spot(laid, id).x));
    for (const id of ['p1', 'p2', 'x1']) expect(columns).toContain(spot(laid, id).x);
  });

  it('is a column at the start and one at the end across', () => {
    const laid = arrange(input, { ...NORMAL, direction: 'across' });
    const app = laid.clusters.get('app')!;
    expect(spot(laid, 'p1').x + 200).toBeLessThan(app.x);
    expect(spot(laid, 'x1').x).toBeGreaterThan(app.x + app.width);
  });
});

describe('bands', () => {
  const members: Record<string, string[]> = { data: ['db', 'files'], channels: ['web', 'app', 'desk'], 'services one': ['s1', 's2', 's3', 's4', 's5'], 'services two': ['t1', 't2'] };
  const input: ArrangeInput = {
    boxes: [box('user', { side: 'before' }), ...Object.entries(members).flatMap(([cluster, ids]) => ids.map((id) => box(id, { cluster })))],
    clusters: [{ id: 'app', padding: NO_PAD }, ...Object.keys(members).map((id) => ({ id, parent: 'app', padding: NO_PAD, band: id.split(' ')[0] }))],
    links: links('user>web user>app web>s1 app>s2 desk>s3 s1>t1 s2>t2 s1>db s3>db s4>files t1>db s5>s1'),
  };
  const laid = arrange(input, { ...NORMAL, direction: 'down' });
  const rect = (id: string) => laid.clusters.get(id)!;

  it('stand in the order the links run, from what is before them', () => {
    expect(rect('channels').y + rect('channels').height).toBeLessThan(rect('services one').y);
    expect(rect('services one').y + rect('services one').height).toBeLessThan(rect('data').y);
  });

  it('hold the clusters that share one side by side, and none meets another', () => {
    expect(rect('services one').y).toBe(rect('services two').y);
    expect(tooClose(new Map([...laid.clusters].filter(([id]) => id !== 'app')), 35)).toEqual([]);
  });

  it('share their columns from one band to the next', () => {
    const columnsOf = (ids: string[]) => [...new Set(ids.map((id) => spot(laid, id).x))].sort((a, b) => a - b);
    const services = columnsOf([...members['services one'], ...members['services two']]);
    expect(services.slice(0, 3)).toEqual(columnsOf(members.channels));
    expect(services.slice(0, 2)).toEqual(columnsOf(members.data));
  });
});
