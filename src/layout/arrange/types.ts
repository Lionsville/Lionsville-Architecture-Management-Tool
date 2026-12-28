// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What an arrangement is asked, and what it answers: rectangles, ids and links
 * in, positions out. Nothing here knows what a box stands for.
 */

export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Spot { x: number; y: number }
export interface Frame extends Spot { width: number; height: number }

export interface ArrangeBox {
  id: string;
  width: number;
  height: number;
  /** The cluster it stands in; absent, it stands free. */
  cluster?: string;
  /** Only for a box that stands free: ahead of everything else along the flow, or after it. */
  side?: 'before' | 'after';
}

export interface ArrangeCluster {
  id: string;
  /** The cluster this one stands in: one level deep, or two. */
  parent?: string;
  /** What its rect keeps clear round its members, its title's room included. */
  padding: Insets;
  /** Clusters with the same band stand side by side, and the bands stand in the order of the flow. */
  band?: string;
  /** Where it stands in its parent, where somebody has said: the row, and its place in it. Its siblings all say it, or none. */
  place?: { row: number; at: number };
}

export interface ArrangeLink {
  id: string;
  source: string;
  target: string;
  /** How much it counts beside the others; 1 unless said. */
  weight?: number;
  /** Runs both ways, so it has no direction to be drawn against. */
  twoWay?: boolean;
  /** Its name is this wide: a little of it is held free between two layers, never all. */
  label?: number;
}

/** Something that stands outside what is arranged, on this side of it; a link may end there. */
export interface ArrangeAnchor { id: string; edge: 'left' | 'right' | 'top' | 'bottom' }

export interface ArrangeInput {
  boxes: readonly ArrangeBox[];
  clusters?: readonly ArrangeCluster[];
  links: readonly ArrangeLink[];
  anchors?: readonly ArrangeAnchor[];
}

export type Flow = 'down' | 'across';

export interface ArrangeOptions {
  /** Which way the links run; `either` tries both and keeps the better. */
  direction: Flow | 'either';
  /** The way they run inside a cluster, where that is another. */
  within?: Flow;
  /** The least room between two boxes. */
  gap: number;
  /** Width over height of the window it is to fill; 16:10 unless said. */
  aspect?: number;
}

export interface Arrangement {
  boxes: Map<string, Spot>;
  clusters: Map<string, Frame>;
  width: number;
  height: number;
  score: Score;
}

/** Why one candidate was kept over another; every part is a cost, in the same unit (`score.ts`). */
export interface Score { fit: number; length: number; crossings: number; bends: number; backward: number; total: number }
