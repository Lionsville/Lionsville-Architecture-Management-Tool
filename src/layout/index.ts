// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Where things end up on the canvas: tidy, ELK, and the line router.
 * Pure — it computes geometry and draws nothing.
 */

/**
 * Hand the router a factory for its worker, so routing runs off the main
 * thread. Constructing a worker is bundler-specific, so the composition owns
 * the `new Worker(...)` — without a factory everything routes in-process.
 */
export { configureRouterWorker, terminateRouterWorker } from './routerTransport'
/** Where drawn lines cross, and a line as a path that hops over the ones it crosses. */
export { lineJumps, pathWithJumps } from './lineJumps'
export type { DrawnLine, LineJump } from './lineJumps'

/**
 * The same arrangement for the placement engine. ELK's layered algorithm is
 * synchronous and its cost grows steeply with the board, so on the main thread
 * a Tidy of three hundred boxes is five seconds of frozen window; beside it,
 * it is five seconds somebody can watch and cancel.
 */
export { configureElkWorker, cancelElkLayout, canCancelElkLayout } from './elkLayout'
/** What a Tidy answers when it will not lay a board out, and how big is too big. */
export { isLayoutRefusal, LayoutRefused, MAX_TIDY_NODES } from './elkLayout'
export type { LayoutRefusal } from './elkLayout'
/** Aligning and spacing a set of boxes: pure geometry the canvas and the agent share. */
export { alignNodes, distributeNodes } from './alignDistribute'
export type { AlignAxis, DistributeAxis, NodeBounds, PositionUpdate } from './alignDistribute'
