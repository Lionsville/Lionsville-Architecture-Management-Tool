// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { clipped, textWidth, widestWord, wrapped } from './text'

describe('words in lines', () => {
  it('keeps every line in its width and every word in the text', () => {
    const name = 'Timetable and crew planning for school holidays'
    const lines = wrapped(name, 140, 18)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(' ')).toBe(name)
    for (const line of lines) expect(textWidth(line, 18)).toBeLessThanOrEqual(140)
  })

  it('parts a joined word at its joint, and cuts one that has none, leaving nothing out', () => {
    expect(wrapped('Intake/Review', 70, 18)).toEqual(['Intake/', 'Review'])
    const long = 'Fahrplanauskunftsdienst'
    const cut = wrapped(long, 90, 18)
    expect(cut.length).toBeGreaterThan(1)
    expect(cut.join('')).toBe(long)
    expect(widestWord('Intake/Review it', 18)).toBeCloseTo(Math.max(textWidth('Intake/', 18), textWidth('Review', 18)))
  })

  it('clips a text that may be, and says it did', () => {
    const lines = clipped('Tries timetables until the money or the night runs out.', 120, 15, 2)
    expect(lines).toHaveLength(2)
    expect(lines[1].endsWith('…')).toBe(true)
    expect(textWidth(lines[1], 15)).toBeLessThanOrEqual(120)
    expect(clipped('Short', 120, 15, 2)).toEqual(['Short'])
  })

  it('counts a letter it does not know as a wide one', () => {
    expect(textWidth('é', 100)).toBeGreaterThan(textWidth('e', 100))
    expect(textWidth('路', 100)).toBeGreaterThan(textWidth('é', 100))
    expect(wrapped('', 100, 15)).toEqual([])
  })
})
