// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Where things end up on the canvas: tidy over
 * `arrange/`, which places, and the libavoid router.
 * Pure — it computes geometry and draws nothing.
 */

/** Where the app publishes `libavoid.wasm`; call once before the editor routes. */
export { configureLibavoidWasm } from './libavoidRouter'
/**
 * Hand the router a factory for its worker, so routing runs off the main
 * thread. Constructing a worker is bundler-specific, so the composition owns
 * the `new Worker(...)` — without a factory everything routes in-process.
 */
export { configureLibavoidWorker, terminateLibavoidWorker } from './libavoidRouter'

/** What a Tidy answers when it will not lay a board out, and how big is too big. */
export { isLayoutRefusal, LayoutRefused } from './layoutRefusal'
export type { LayoutRefusal } from './layoutRefusal'
export { MAX_TIDY_NODES } from './tidy'
/** Aligning and spacing a set of boxes: pure geometry the canvas and the agent share. */
export { alignNodes, distributeNodes } from './alignDistribute'
export type { AlignAxis, DistributeAxis, NodeBounds, PositionUpdate } from './alignDistribute'
