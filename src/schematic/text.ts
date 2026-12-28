// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * How wide words are, worked out and not measured, so a schematic is laid out in
 * node and comes out the same in every process.
 *
 * The widths are Source Sans 3's at weight 600, in hundredths of an em, for the
 * characters from the space to the tilde; anything else counts as a wide letter. A
 * little is added, because a picture opened where the typeface is not installed
 * falls back on one that is a bit wider.
 */
const ADVANCE = [
  20, 32, 48, 51, 51, 84, 64, 28, 32, 32, 44, 51, 28, 32, 28, 34, 51, 51, 51, 51, 51, 51, 51, 51, 51, 51, 28, 28, 51, 51, 51, 44,
  88, 56, 60, 58, 63, 54, 51, 63, 66, 28, 49, 60, 50, 75, 66, 67, 58, 67, 59, 54, 55, 66, 54, 80, 54, 50, 54, 32, 34, 32, 51, 50,
  55, 52, 56, 46, 56, 51, 32, 52, 56, 26, 26, 52, 27, 84, 56, 55, 56, 56, 37, 43, 36, 56, 50, 75, 48, 49, 44, 32, 25, 32, 51,
]
const OTHER = 60
/** An ideograph and most of what else stands far up the table is as wide as it is high. */
const SQUARE_FROM = 0x2e80
const ROOM = 1.05

export function textWidth(text: string, size: number): number {
  let width = 0
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0
    width += ADVANCE[code - 32] ?? (code >= SQUARE_FROM ? 100 : OTHER)
  }
  return (width / 100) * size * ROOM
}

/** Where a word may be parted: after a slash, a hyphen or an underscore, as a name joined out of two is. */
const piecesOf = (word: string) => word.split(/(?<=[/_-])(?=.)/)

/** A piece wider than the line, cut where it must be: nothing of a name is ever left out. */
function cutToFit(piece: string, width: number, size: number): string[] {
  if (textWidth(piece, size) <= width) return [piece]
  const held: string[] = []
  let line = ''
  for (const letter of piece) {
    if (line && textWidth(line + letter, size) > width) { held.push(line); line = '' }
    line += letter
  }
  return line ? [...held, line] : held
}

/** Words over as many lines as they need. */
export function wrapped(text: string, width: number, size: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    piecesOf(word).flatMap((piece) => cutToFit(piece, width, size)).forEach((piece, at) => {
      const joined = line === '' ? piece : `${line}${at === 0 ? ' ' : ''}${piece}`
      if (line === '' || textWidth(joined, size) <= width) { line = joined; return }
      lines.push(line)
      line = piece
    })
  }
  return line === '' ? lines : [...lines, line]
}

/** Words over at most so many lines, the last ending in an ellipsis where there was more. */
export function clipped(text: string, width: number, size: number, most: number): string[] {
  const lines = wrapped(text, width, size)
  if (lines.length <= most) return lines
  let last = lines[most - 1]
  while (last.length > 1 && textWidth(`${last}…`, size) > width) last = last.slice(0, -1)
  return [...lines.slice(0, most - 1), `${last.replace(/[\s,;:·-]+$/, '')}…`]
}

/** The widest thing in it that cannot be parted: the least room a name needs. */
export function widestWord(text: string, size: number): number {
  return Math.max(0, ...text.split(/\s+/).flatMap(piecesOf).map((piece) => textWidth(piece, size)))
}
