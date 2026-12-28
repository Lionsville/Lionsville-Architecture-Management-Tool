// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Which lines hop over which, off the cards and the lines a board draws (ADR-0053). */
import { describe, expect, it } from 'vitest';
import type { Edge, Node } from '../../flow';
import { jumpsOn } from './LineJumps';

const card = (id: string, x: number, y: number): Node => ({ id, position: { x, y }, width: 100, height: 100, data: {} });
const line = (id: string, source: string, target: string, data: Record<string, unknown> = {}): Edge => ({ id, source, target, data });

// west—east runs level through the middle, and north—south upright across it.
const cards = [card('west', 0, 300), card('east', 800, 300), card('north', 400, 0), card('south', 400, 700)];
const level = line('level', 'west', 'east');
const upright = line('upright', 'north', 'south');

describe('hops on a board', () => {
  it('are the level line’s, where the upright one runs under it', () => {
    const jumps = jumpsOn(cards, [level, upright]);
    expect([...jumps.keys()]).toEqual(['level']);
    expect(jumps.get('level')).toMatchObject([{ at: { x: 450, y: 350 } }]);
  });

  it('follow a card that moves, and go with the crossing', () => {
    expect(jumpsOn([...cards.slice(0, 2), card('north', 500, 0), card('south', 500, 700)], [level, upright]).get('level')).toMatchObject([{ at: { x: 550 } }]);
    expect(jumpsOn([...cards.slice(0, 2), card('north', 1200, 0), card('south', 1200, 700)], [level, upright]).size).toBe(0);
  });

  it('are none over a curve, nor for a line whose card is not on the board', () => {
    expect(jumpsOn(cards, [level, line('upright', 'north', 'south', { routing: 'curved' })]).size).toBe(0);
    expect(jumpsOn(cards.slice(0, 3), [level, upright]).size).toBe(0);
  });
});
