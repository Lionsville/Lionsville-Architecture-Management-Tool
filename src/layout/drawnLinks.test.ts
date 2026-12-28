// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { laidOut } from '../model/testFixtures';
import type { DesignElement, DesignModel, Relation } from '../model/types';
import { drawnLinks } from './drawnLinks';

const element = (id: string, kind: DesignElement['kind'], parentId?: string): DesignElement => ({
  id, kind, name: id, lifecycle: 'live', isManaged: true, aspects: {}, ...(parentId ? { parentId } : {}),
});
const flow = (id: string, sourceId: string, targetId: string, extra: Partial<Relation> = {}): Relation =>
  ({ type: 'flow', id, sourceId, targetId, isBidirectional: false, ...extra }) as Relation;

function links(relations: Relation[]) {
  const diagram = laidOut({
    id: 'd', kind: 'container', name: 'd', applicationElementId: 'app',
    placements: ['app', 'web', 'api', 'other', 'cluster'].map((id) => ({ id, x: 0, y: 0 })),
  });
  const model: DesignModel = {
    name: 'ACME',
    elements: [element('app', 'application'), element('web', 'component', 'app'), element('api', 'component', 'app'), element('other', 'application'), element('inner', 'component', 'other'), element('cluster', 'platform')],
    relations, diagrams: [diagram],
  };
  return drawnLinks(model, diagram);
}

describe('drawnLinks', () => {
  it('is the lines of the board: flows between what is placed, and nothing that hosts or serves', () => {
    expect(links([
      flow('a', 'web', 'api'), flow('b', 'web', 'nowhere'),
      { type: 'hostedOn', id: 'c', sourceId: 'api', targetId: 'cluster' } as Relation,
    ])).toEqual([{ id: 'a', source: 'web', target: 'api' }]);
  });

  it('ends a line to another application\'s container at that application, as it is drawn', () => {
    expect(links([flow('a', 'api', 'inner')])).toEqual([{ id: 'a', source: 'api', target: 'other' }]);
  });

  it('leaves an interface out where it has landed on a container', () => {
    expect(links([flow('outer', 'other', 'app'), flow('landing', 'other', 'api', { refines: 'outer' } as Partial<Relation>)]).map((link) => link.id)).toEqual(['landing']);
  });

  it('says which run both ways, and how wide a name is', () => {
    const [link] = links([flow('a', 'web', 'api', { isBidirectional: true, label: 'orders' } as Partial<Relation>)]);
    expect(link.twoWay).toBe(true);
    expect(link.label).toBeGreaterThan(20);
  });
});
