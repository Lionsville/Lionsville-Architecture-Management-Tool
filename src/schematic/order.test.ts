// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { tellingLabel } from './flows'
import { bestOrder, inFlowOrder, linksOf, orderBands, orderRow } from './order'

describe('the order of bands', () => {
  it('stands what people use at the top, what reaches outside at the foot, and a caller over what it calls', () => {
    const links = linksOf([['people', 'screen'], ['screen', 'logic'], ['logic', 'rules'], ['rules', 'feeds'], ['feeds', 'outside']])
    expect(orderBands(['feeds', 'logic', 'rules', 'screen'], links, 'people', 'outside')).toEqual(['screen', 'logic', 'rules', 'feeds'])
  })

  it('keeps that order where the data is pushed up from the foot', () => {
    const links = linksOf([['people', 'screen'], ['outside', 'intake'], ['intake', 'store'], ['store', 'serving'], ['serving', 'screen']])
    expect(orderBands(['intake', 'screen', 'serving', 'store'], links, 'people', 'outside')).toEqual(['screen', 'serving', 'store', 'intake'])
  })

  it('leaves equals in the order they came, and takes one or none as they are', () => {
    expect(orderBands(['a', 'b', 'c'], linksOf([]), undefined, undefined)).toEqual(['a', 'b', 'c'])
    expect(bestOrder(['a'], () => 0)).toEqual(['a'])
    expect(bestOrder([], () => 0)).toEqual([])
  })

  it('finds a chain among more than can all be tried', () => {
    const chain = Array.from({ length: 11 }, (_, at) => `b${at}`)
    const links = linksOf([['people', 'b0'], ...chain.slice(1).map((id, at) => [`b${at}`, id] as const), ['b10', 'outside']])
    const jumbled = [...chain].sort((a, b) => (Number(a.slice(1)) * 7) % 11 - (Number(b.slice(1)) * 7) % 11)
    expect(orderBands(jumbled, links, 'people', 'outside')).toEqual(chain)
  })
})

describe('the order in a row', () => {
  it('runs rightwards, neighbours side by side', () => {
    expect(orderRow(['record', 'solve', 'guess'], linksOf([['guess', 'solve'], ['solve', 'record'], ['solve', 'record']]))).toEqual(['guess', 'solve', 'record'])
  })

  it('puts what starts a line before what it reaches, and gets out of a loop', () => {
    expect(inFlowOrder(['c', 'b', 'a'], linksOf([['a', 'b'], ['b', 'c']]))).toEqual(['a', 'b', 'c'])
    expect(inFlowOrder(['a', 'b'], linksOf([['a', 'b'], ['b', 'a']]))).toEqual(['a', 'b'])
  })
})

describe('the label that says most', () => {
  it('is the one whose words the others use', () => {
    expect(tellingLabel(['reads the timetable', 'pings', 'reads the timetable of a shift'])).toBe('reads the timetable of a shift')
  })

  it('says what happens before it names a thing', () => {
    expect(tellingLabel(['the timetable of a whole week', 'asks for a slot'])).toBe('asks for a slot')
  })

  it('is no longer than an arrow should say where there is a shorter one', () => {
    expect(tellingLabel(['loads each stop with its name, its place, its shelter and its timetable board', 'loads roads'])).toBe('loads roads')
  })

  it('does not waver with the order they come in, and is nothing where there is none', () => {
    expect(tellingLabel(['bb aa', 'aa bb'])).toBe(tellingLabel(['aa bb', 'bb aa']))
    expect(tellingLabel([])).toBeUndefined()
  })
})
