// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeLines, type RouterInput } from './router';
import { box, line } from './router/testing/boards';
import {
  configureRouterWorker, routeBoard, terminateRouterWorker, type RouterWorkerRequest, type RouterWorkerResponse,
} from './routerTransport';

/** The transport, over a stand-in worker that runs the real worker's body when it is told to. */
const BOARD: RouterInput = {
  nodes: [box('a', 0, 0), box('b', 400, 300), box('c', 0, 300)], groups: [], connections: [line('1', 'a', 'b'), line('2', 'c', 'b')],
};

class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((event: { data: RouterWorkerResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  asked: RouterWorkerRequest[] = [];
  terminate = vi.fn();
  constructor() { FakeWorker.made.push(this); }
  postMessage(request: RouterWorkerRequest): void { this.asked.push(structuredClone(request)); }
  answer(response: RouterWorkerResponse): void { this.onmessage?.({ data: response }); }
  answerAll(): void {
    for (const { id, input, options } of this.asked.splice(0)) {
      const { routes, skipped } = routeLines(input, options);
      this.answer({ id, ok: true, routes: [...routes], skipped });
    }
  }
}

const withWorker = () => configureRouterWorker(() => new FakeWorker() as unknown as Worker);

afterEach(() => {
  terminateRouterWorker();
  configureRouterWorker(undefined);
  FakeWorker.made = [];
});

describe('routeBoard', () => {
  it('routes on this thread without a worker, exactly as the router does', async () => {
    expect(await routeBoard(BOARD)).toEqual(routeLines(BOARD));
  });

  it('gives the same answer through a worker, options and all, and keeps the one worker', async () => {
    withWorker();
    const options = { only: new Set(['2']), keep: new Map([['1', [{ x: 80, y: 340 }]]]) };
    const answers = Promise.all([routeBoard(BOARD), routeBoard(BOARD, options)]);
    FakeWorker.made[0]!.answerAll();
    expect(await answers).toEqual([routeLines(BOARD), routeLines(BOARD, options)]);
    expect(FakeWorker.made).toHaveLength(1);
  });

  it('settles each request by its own answer, whatever order they come in', async () => {
    withWorker();
    const [first, second] = [routeBoard(BOARD), routeBoard(BOARD, { only: new Set(['1']) })];
    const fake = FakeWorker.made[0]!;
    fake.asked.reverse();
    fake.answerAll();
    expect((await first).routes.size).toBe(2);
    expect((await second).routes.size).toBe(1);
  });

  it('turns a failure in the worker into an error that says it', async () => {
    withWorker();
    const failed = routeBoard(BOARD);
    const fake = FakeWorker.made[0]!;
    fake.answer({ id: fake.asked[0]!.id, ok: false, message: 'no such board' });
    await expect(failed).rejects.toThrow('no such board');
  });

  it('fails what is in flight when the worker dies or is stopped, and builds a fresh one for the next', async () => {
    withWorker();
    const lost = routeBoard(BOARD);
    FakeWorker.made[0]!.onerror!();
    await expect(lost).rejects.toThrow(/Try again/);
    expect(FakeWorker.made[0]!.terminate).toHaveBeenCalled();

    const stopped = routeBoard(BOARD);
    terminateRouterWorker('Enough.');
    await expect(stopped).rejects.toThrow('Enough.');

    const next = routeBoard(BOARD);
    FakeWorker.made[2]!.answerAll();
    expect((await next).routes.size).toBe(2);
  });

  it('ignores an answer to a request that is settled already', async () => {
    withWorker();
    const stopped = routeBoard(BOARD);
    const fake = FakeWorker.made[0]!;
    const { id } = fake.asked[0]!;
    terminateRouterWorker('Enough.');
    await expect(stopped).rejects.toThrow('Enough.');
    expect(() => fake.answer({ id, ok: true, routes: [], skipped: [] })).not.toThrow();
  });
});
