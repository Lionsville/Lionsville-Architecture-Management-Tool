// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { joinParallel, layersOf, type Edge } from './graph';

const edge = (a: number, b: number, flow = 1): Edge => ({ a, b, weight: 1, flow });

describe('joinParallel', () => {
  it('makes one link of a pair, whichever way each runs, with their weights together', () => {
    expect(joinParallel([edge(2, 1), edge(1, 2), edge(1, 2), edge(3, 3)])).toEqual([{ a: 1, b: 2, weight: 3, flow: 1 }]);
  });
});

describe('layersOf', () => {
  it('puts each behind everything that leads to it', () => {
    expect([...layersOf([0, 1, 2, 3], [edge(0, 1), edge(1, 2), edge(0, 2), edge(2, 3)]).values()]).toEqual([0, 1, 2, 3]);
  });

  it('reads a link backwards where more runs back', () => {
    expect(layersOf([0, 1], [edge(0, 1, -1)])).toEqual(new Map([[0, 1], [1, 0]]));
  });

  it('lets a source down to what it leads to', () => {
    expect(layersOf([0, 1, 2, 3], [edge(0, 1), edge(1, 2), edge(3, 2)]).get(3)).toBe(1);
  });

  it('cuts a loop once and layers the rest', () => {
    const layers = layersOf([0, 1, 2], [edge(0, 1), edge(1, 2), edge(0, 2, -1)]);
    expect(new Set(layers.values())).toEqual(new Set([0, 1, 2]));
  });
});
