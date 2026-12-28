// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { Point } from '../model/types';
import { routeLines, type RouteOptions, type RouterInput, type RouterResult, type SkippedLines } from './router';

/**
 * Where a routing pass runs: in a worker when the host configured one, on this thread
 * otherwise. Both run {@link routeLines}, so a board has one geometry either way.
 *
 * A pass is synchronous, and on a crowded board of hundreds of lines it takes longer
 * than a frame. Beside the thread the window stays live, and a pass nobody wants any
 * more can be stopped by stopping the worker.
 */

/**
 * Most lines a board may have before the editor stops previewing routes *during* a
 * drag and routes on the drop instead.
 *
 * Measured 28 December 2026 on a busy laptop (`routing.perf.test.ts`), one whole-board
 * pass, which is how far the lines lag behind the card:
 *
 * | lines | boxes | pass   | refreshes / second |
 * | ----- | ----- | ------ | ------------------ |
 * | 60    | 45    | 15 ms  | 66                 |
 * | 120   | 80    | 41 ms  | 24                 |
 * | 200   | 110   | 84 ms  | 12                 |
 * | 250   | 130   | 114 ms | 9                  |
 * | 300   | 150   | 169 ms | 6                  |
 *
 * Below ten a second the lines trail visibly, which is worse than lines that wait for
 * the drop. Decided once, when a drag starts: switching the preview off under
 * somebody's hand is a flicker of its own.
 */
export const MAX_CONNECTIONS_FOR_DRAG_PREVIEW = 200;

/**
 * How long a preview pass may take before it counts as never coming back.
 *
 * Not a timeout on slowness: a pass is bounded by its work limit. It covers a worker
 * that is gone rather than late, and the answer is to stop it so that the next request
 * builds a fresh one.
 */
export const PREVIEW_WATCHDOG_MS = 5000;

/**
 * How long the drag preview keeps drawing after the mouse comes up, waiting for the
 * commit to catch up with it.
 *
 * At the moment of release the model still holds the routes from before the drag, and
 * drawing those until the drag-end pass lands would be the snap the preview exists to
 * hide. The handover normally ends when the stored routes come to equal the previewed
 * ones; this is the backstop for when they never do, and past it the board would be
 * showing geometry nobody will save.
 */
export const PREVIEW_HANDOVER_MS = 1500;

/** Main to worker. */
export interface RouterWorkerRequest {
  id: number;
  input: RouterInput;
  options: RouteOptions;
}

/** Worker to main. Routes come back as entries, which read plainly in the browser's tools. */
export type RouterWorkerResponse =
  | { id: number; ok: true; routes: [string, Point[]][]; skipped: SkippedLines[] }
  | { id: number; ok: false; message: string };

interface PendingRequest {
  resolve(result: RouterResult): void;
  reject(error: unknown): void;
}

let workerFactory: (() => Worker) | undefined;
let worker: Worker | undefined;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();

/**
 * Hand over a way to construct the routing worker. Constructing one is particular to
 * the bundler, so the composition owns it; without a factory everything routes on this
 * thread, which is what tests and node do.
 */
export function configureRouterWorker(factory: (() => Worker) | undefined): void {
  workerFactory = factory;
}

/**
 * Stop the routing worker, failing every request still in flight. The next request
 * builds a fresh one.
 */
export function terminateRouterWorker(reason = 'The routing worker was stopped.'): void {
  worker?.terminate();
  worker = undefined;
  const inFlight = [...pending.values()];
  pending.clear();
  for (const request of inFlight) request.reject(new Error(reason));
}

function ensureWorker(factory: () => Worker): Worker {
  if (worker) return worker;
  const created = factory();
  created.onmessage = (event: MessageEvent<RouterWorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) return; // stopped, and settled already
    pending.delete(response.id);
    if (response.ok) request.resolve({ routes: new Map(response.routes), skipped: response.skipped });
    else request.reject(new Error(response.message));
  };
  // The module failed to load, or the thread died: this worker answers nobody again, and the next one may.
  created.onerror = () => terminateRouterWorker('The routing worker failed. Try again.');
  worker = created;
  return created;
}

/** Route a board: {@link routeLines}, in the worker when there is one. */
export async function routeBoard(input: RouterInput, options: RouteOptions = {}): Promise<RouterResult> {
  if (!workerFactory) return routeLines(input, options);
  const target = ensureWorker(workerFactory);
  const id = nextRequestId++;
  return new Promise<RouterResult>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const request: RouterWorkerRequest = { id, input, options };
    target.postMessage(request);
  });
}
