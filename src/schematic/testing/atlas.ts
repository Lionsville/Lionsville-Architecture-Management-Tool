// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Atlas, a made-up timetable planner for a made-up bus company: a system with bands, blocks, and lines that run every way. */
import { connection, element } from '../../model/testFixtures'
import type { DesignDiagram, DesignElement, DesignModel, Relation } from '../../model/types'

const part = (id: string, name: string, category: string | undefined, over: Partial<DesignElement> = {}) => (
  element(id, { kind: 'component', parentId: 'atlas', name, ...(category ? { category } : {}), ...over })
)
const outside = (id: string, name: string) => element(id, { name, outside: true, category: 'City systems' })
const actor = (id: string, name: string) => element(id, { kind: 'actor', name })

export const ATLAS_ELEMENTS: DesignElement[] = [
  element('atlas', { name: 'Atlas', category: 'Planning', description: 'Plans which bus drives **which line**.\n\nA second paragraph.' }),
  actor('planner', 'Line planner'), actor('driver', 'Driver'),
  part('web', 'Planner screen', 'Screens'), part('app', 'Driver app', 'Screens', { technology: 'Phone' }),
  part('api', 'Timetable API', 'Services'), part('notices', 'Notices', 'Services', { lifecycle: 'planned' }),
  part('forecast', 'Passenger forecast', 'Planning · Forecast'), part('weather', 'Weather model', 'Planning · Forecast'),
  part('solver', 'Timetable solver', 'Planning · Solving', { description: 'Tries timetables.' }), part('runs', 'Run queue', 'Planning · Solving'),
  part('archive', 'Archive of runs', 'Planning · History'),
  part('stops', 'Stops and lines', 'Planning · Network'), part('fleet', 'Fleet table', 'Planning · Network'), part('roads', 'Road graph', 'Planning · Network'),
  part('loader', 'Loader', 'Data in'), part('store', 'Raw store', 'Data in'),
  outside('traffic', 'Traffic feed'), outside('tickets', 'Ticket sales'), outside('works', 'Road works'),
  element('payroll', { name: 'Payroll' }), part('payslip', 'Payslip maker', undefined, { parentId: 'payroll' }),
]

export const ATLAS_RELATIONS: Relation[] = [
  connection('face', 'planner', 'atlas', { label: 'Plans the week' }),
  connection('plans', 'planner', 'web', { label: 'plans the week', protocol: 'HTTPS', refines: 'face' }),
  connection('drives', 'driver', 'app', { label: 'reads the shift', protocol: 'HTTPS' }),
  connection('web-api', 'web', 'api', { label: 'reads timetables', protocol: 'REST' }),
  connection('app-api', 'app', 'api', { label: 'reads the timetable of a shift', protocol: 'REST' }),
  connection('notice-app', 'notices', 'app', { label: 'sends a notice', protocol: 'push' }),
  connection('api-notices', 'api', 'notices', { label: 'asks for a notice' }),
  connection('api-solver', 'api', 'solver', { label: 'asks for a timetable' }),
  connection('api-runs', 'api', 'runs', { label: 'follows a run' }),
  connection('solver-forecast', 'solver', 'forecast', { label: 'reads the forecast' }),
  connection('solver-archive', 'solver', 'archive', { label: 'keeps each run' }),
  connection('solver-stops', 'solver', 'stops', { label: 'reads stops' }),
  connection('solver-fleet', 'solver', 'fleet', { label: 'reads the fleet' }),
  connection('forecast-stops', 'forecast', 'stops', { label: 'reads stops' }),
  connection('archive-stops', 'archive', 'stops', { label: 'names the stops' }),
  connection('loader-stops', 'loader', 'stops', { label: 'loads stops' }),
  connection('loader-roads', 'loader', 'roads', { label: 'loads roads' }),
  connection('loader-store', 'loader', 'store', { label: 'keeps what came in' }),
  connection('loader-traffic', 'loader', 'traffic', { label: 'reads traffic', protocol: 'REST' }),
  connection('loader-tickets', 'loader', 'tickets', { label: 'reads sales', protocol: 'SFTP' }),
  connection('loader-works', 'loader', 'works', { label: 'reads road works', protocol: 'REST' }),
  connection('planner-stops', 'planner', 'stops', { label: 'corrects a stop' }),
  connection('driver-stops', 'driver', 'fleet', { label: 'reports a broken bus' }),
  connection('payslip-api', 'payslip', 'api', { label: 'reads the hours driven' }),
]

const VIEW = 'atlas-inside'

export function containerView(over: Partial<DesignDiagram> = {}): DesignDiagram {
  const inside = ATLAS_ELEMENTS.filter((one) => one.id !== 'payslip').map((one) => ({ id: one.id }))
  return { id: VIEW, kind: 'container', name: 'Atlas, inside', applicationElementId: 'atlas', members: inside, geometry: { nodes: [] }, ...over }
}

export function modelOf(elements: DesignElement[], relations: Relation[], diagrams: DesignDiagram[]): DesignModel {
  return { name: 'A bus company', elements, relations, diagrams } as DesignModel
}

export function atlas(over: { elements?: DesignElement[]; relations?: Relation[]; view?: Partial<DesignDiagram> } = {}): { model: DesignModel; diagram: DesignDiagram } {
  const diagram = containerView(over.view)
  return { model: modelOf(over.elements ?? ATLAS_ELEMENTS, over.relations ?? ATLAS_RELATIONS, [diagram]), diagram }
}

/** The bus company's applications: groups, channels, both kinds of neighbour and what it all runs on. */
export function landscape(groups = true): { model: DesignModel; diagram: DesignDiagram } {
  const applications = [
    ['timetables', 'Timetables', 'Planning'], ['crews', 'Crew roster', 'Planning'], ['depots', 'Depots', 'Operations'],
    ['repairs', 'Repairs', 'Operations'], ['sales', 'Sales', 'Money'], ['ledger', 'Ledger', 'Money'], ['lines', 'Line register', 'Master data'],
  ] as const
  const elements = [
    actor('planner', 'Line planner'), actor('mechanic', 'Mechanic'),
    element('site', { name: 'Public site' }),
    ...applications.map(([id, name, category]) => element(id, { name, category, ...(id === 'repairs' ? { lifecycle: 'retiring' as const } : {}) })),
    element('bank', { name: 'Bank', outside: true }), element('city', { name: 'City hall', outside: true }),
    element('cloud', { kind: 'platform', name: 'Cloud account' }), element('cluster', { kind: 'platform', name: 'Cluster', parentId: 'cloud' }),
  ]
  const relations = [
    connection('1', 'planner', 'timetables', { label: 'plans the week' }), connection('2', 'planner', 'crews', { label: 'fills the roster' }),
    connection('3', 'mechanic', 'repairs', { label: 'closes a repair' }), connection('4', 'site', 'timetables', { label: 'shows departures' }),
    connection('5', 'site', 'sales', { label: 'sells a ticket' }), connection('6', 'sales', 'ledger', { label: 'posts a sale' }),
    connection('7', 'ledger', 'bank', { label: 'pays' }), connection('8', 'timetables', 'lines', { label: 'reads lines' }),
    connection('9', 'depots', 'lines', { label: 'reads lines' }), connection('10', 'sales', 'lines', { label: 'reads lines' }),
    connection('11', 'timetables', 'city', { label: 'reports punctuality' }), connection('12', 'crews', 'depots', { label: 'sends a crew' }),
    connection('13', 'timetables', 'cluster', { type: 'hostedOn' }),
  ]
  const zoneOf = (one: DesignElement) => {
    if (one.kind === 'actor') return 'actors' as const
    if (one.kind === 'platform') return 'management' as const
    if (one.id === 'site') return 'inputChannels' as const
    return one.outside ? 'externalSystems' as const : 'landscape' as const
  }
  const diagram: DesignDiagram = {
    id: 'bus-landscape', kind: 'layer7', name: 'Bus company', geometry: { nodes: [] },
    members: elements.map((one) => ({ id: one.id, zone: zoneOf(one), ...(groups && zoneOf(one) === 'landscape' ? { group: `g-${one.category}` } : {}) })),
    ...(groups ? { groups: ['Planning', 'Operations', 'Money', 'Master data'].map((name) => ({ id: `g-${name}`, name })) } : {}),
  }
  return { model: modelOf(elements, relations, [diagram]), diagram }
}
