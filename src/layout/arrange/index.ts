// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Placement: rectangles and links in, positions out (ADR-0053). Pure, and it never sees the model. */
export { arrange } from './arrange';
export type {
  ArrangeAnchor, ArrangeBox, ArrangeCluster, ArrangeInput, ArrangeLink, ArrangeOptions, Arrangement, Flow, Frame, Insets, Score, Spot,
} from './types';
