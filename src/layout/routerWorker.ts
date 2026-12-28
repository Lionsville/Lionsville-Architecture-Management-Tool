// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { routeLines } from './router';
import type { RouterWorkerRequest, RouterWorkerResponse } from './routerTransport';

/**
 * The routing worker's body: read a request, route, post the answer back. It runs the
 * same {@link routeLines} the main thread would, so a board has one geometry whether or
 * not the host wired a worker up.
 *
 * The host constructs it (Vite's `?worker` import) and hands the constructor to
 * `configureRouterWorker`. The import must be statically analysable: a computed URL
 * builds clean and then 404s.
 *
 * An error goes back as a message, because one thrown inside a worker surfaces on the
 * main thread as an opaque `error` event.
 */
self.onmessage = (event: MessageEvent<RouterWorkerRequest>) => {
  const { id, input, options } = event.data;
  let response: RouterWorkerResponse;
  try {
    const { routes, skipped } = routeLines(input, options);
    response = { id, ok: true, routes: [...routes], skipped };
  } catch (error: unknown) {
    response = { id, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
};
