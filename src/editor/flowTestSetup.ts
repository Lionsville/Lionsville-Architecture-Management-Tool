// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * jsdom shims a board needs to be drawn as in a browser: ResizeObserver, layout
 * dimensions, SVGElement.getBBox, and the pointer-capture API the board's own
 * drags open with (jsdom implements none of it). Imported explicitly by jsdom component tests — node-env tests stay
 * lean.
 */
export function installFlowMocks(): void {
  for (const name of ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'] as const) {
    if (globalThis.HTMLElement.prototype[name]) continue;
    Object.defineProperty(globalThis.HTMLElement.prototype, name, {
      configurable: true,
      value: () => false,
    });
  }

  /**
   * Entries are delivered in ONE batch per observer, on the microtask after the
   * last `observe`, the way a browser delivers them once per frame.
   */
  class ResizeObserverMock {
    callback: ResizeObserverCallback;
    private pending = new Set<Element>();
    private scheduled = false;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(target: Element) {
      this.pending.add(target);
      if (this.scheduled) return;
      this.scheduled = true;
      queueMicrotask(() => {
        this.scheduled = false;
        const entries = [...this.pending].map((observed) => entryFor(observed));
        this.pending.clear();
        if (entries.length > 0) this.callback(entries, this);
      });
    }
    unobserve(target: Element) {
      this.pending.delete(target);
    }
    disconnect() {
      this.pending.clear();
    }
  }

  // jsdom has no layout, so the entry's rectangle is made of the offset shims below.
  function entryFor(target: Element): ResizeObserverEntry {
    const width = (target as HTMLElement).offsetWidth || 800;
    const height = (target as HTMLElement).offsetHeight || 600;
    const contentRect = {
      x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height, toJSON: () => ({}),
    };
    return { target, contentRect } as unknown as ResizeObserverEntry;
  }
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

  Object.defineProperties(globalThis.HTMLElement.prototype, {
    offsetHeight: {
      configurable: true,
      get() {
        return Number.parseFloat((this as HTMLElement).style.height) || 600;
      },
    },
    offsetWidth: {
      configurable: true,
      get() {
        return Number.parseFloat((this as HTMLElement).style.width) || 800;
      },
    },
  });

  (globalThis.SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect }).getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
}
