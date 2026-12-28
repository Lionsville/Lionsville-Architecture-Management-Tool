// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Labels that keep clear of each other and of what they would cover, and never leave the
 * line they are of. A label sits where its line says; one that would land on another, or
 * on a box, slides along its own line to the nearest place that is clear. It once moved
 * up or down until it was, and on a full board ended a hand's width from its line, in the
 * open or beside another's: a label nobody can say the line of is worse than one covered.
 *
 * In whatever units the rectangles are given in, and React-free.
 */
export type LabelBox = { readonly id: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
type Point = { readonly x: number; readonly y: number }

const GAP = 2

const overlaps = (a: LabelBox, b: LabelBox) =>
  a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP

/**
 * How far each label has to move, by id; a label that stays where it is has no entry.
 * Those that stand clear keep their places first, so one new label does not shuffle a
 * page. `lineOf` is asked only for a label that has to move. With no place clear of both,
 * a label stands clear of the boxes over another label, and with none of that it stays.
 */
export function standOnLines(
  labels: readonly LabelBox[], lineOf: (id: string) => readonly Point[], keepOff: readonly LabelBox[] = [],
): ReadonlyMap<string, { dx: number; dy: number }> {
  const placed: LabelBox[] = []
  const clear = (box: LabelBox, of: readonly LabelBox[]) => !of.some((other) => overlaps(box, other))
  const waiting: LabelBox[] = []
  for (const box of [...labels].sort((a, b) => a.id.localeCompare(b.id))) {
    if (clear(box, keepOff) && clear(box, placed)) placed.push(box)
    else waiting.push(box)
  }
  const moved = new Map<string, { dx: number; dy: number }>()
  for (const box of waiting) {
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const away = (point: Point) => Math.hypot(point.x - from.x, point.y - from.y)
    const places = [...lineOf(box.id)].sort((a, b) => away(a) - away(b))
      .map((point) => ({ ...box, x: point.x - box.width / 2, y: point.y - box.height / 2 }))
      .filter((place) => clear(place, keepOff))
    const at = places.find((place) => clear(place, placed)) ?? (clear(box, keepOff) ? undefined : places[0])
    placed.push(at ?? box)
    if (at) moved.set(box.id, { dx: at.x - box.x, dy: at.y - box.y })
  }
  return moved
}

/** How far a label may lie on a box before it covers what the box says: its own margin. */
const ON_A_BOX = 6

/** The labels that lie on a box even where they were moved to: there is no room for them between two that stand close. */
export function stillCovering(
  labels: readonly LabelBox[], moved: ReadonlyMap<string, { dx: number; dy: number }>, boxes: readonly LabelBox[],
): ReadonlySet<string> {
  return new Set(labels.filter((label) => {
    const { dx, dy } = moved.get(label.id) ?? { dx: 0, dy: 0 }
    const [x, y] = [label.x + dx, label.y + dy]
    return boxes.some((box) => Math.min(x + label.width, box.x + box.width) - Math.max(x, box.x) > ON_A_BOX
      && Math.min(y + label.height, box.y + box.height) - Math.max(y, box.y) > ON_A_BOX)
  }).map((label) => label.id))
}
