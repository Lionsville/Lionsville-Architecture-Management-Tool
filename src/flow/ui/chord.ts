// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** ⌘ or Ctrl, either on any machine: a pinch comes as Ctrl everywhere, and a Mac may have a Windows keyboard. The kit's own rule (`widgets/kit/keys.ts`), said here because the canvas imports nothing. */
export const chordHeld = (event: { ctrlKey: boolean; metaKey: boolean }): boolean => event.metaKey || event.ctrlKey
