// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Where a board stands when it is first shown, and how far off it is read.
 *
 * The frame is worked out before anything is drawn: from the nodes' own positions
 * and declared sizes, in the layout effect, with the drawing hidden until then.
 * There is no fit of the canvas's to race with, and nothing is animated, so a first
 * open cannot paint one corner at full zoom and then fly out of it. A board whose
 * members nobody has placed yet stays hidden until the pass has placed them, since
 * a frame over members all at one point is that same corner; a pass that never ends
 * lets it go after a while, with what there is.
 *
 * The distance is written straight on the canvas's element, because a zoom must not
 * render the cards: Card, Zone and Line read it through CSS (`boardZoomProps`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useFlowStoreApi, type Node, type Viewport } from '../../flow';
import { boardZoomProps } from '../../widgets/kit/zoom';
import type { Rect } from '../../model/types';
import { viewportOverNodes, viewportOverRect } from './fitAll';
import { canvasRooms } from '../../widgets/kit/canvasRoom';
import { useTextScale } from '../../widgets/kit/useTextScale';

/** How long a board waits for a layout pass before it is shown as it stands. */
const LAYOUT_WAIT_MS = 5000;
/** A canvas with no size yet is asked again, a frame at a time, for about a second. */
const SIZE_TRIES = 60;

export function useBoardFrame({ container, nodes, kept, awaiting, ready, emptyFrame, setViewport, drawnAs }: {
  container: RefObject<HTMLDivElement | null>;
  nodes: readonly Node[];
  /** Where this board was left earlier in the session: it goes back there, as the canvas's default. */
  kept: Viewport | undefined;
  /** Nobody has placed its members yet, and a pass is on its way. */
  awaiting: boolean;
  /** The canvas can take a viewport. */
  ready: boolean;
  /** The board's sheet, framed with what is on it (a landscape's bands), and alone on a board with nothing on it. */
  emptyFrame?: Rect;
  setViewport: (viewport: Viewport) => unknown;
  /** What changes the drawing's size besides its cards, as Where it runs grows a boundary: framed again when it changes. */
  drawnAs?: string;
}): { framed: boolean } {
  const flow = useFlowStoreApi();
  const [framed, setFramed] = useState(kept !== undefined);
  const settled = useRef(kept !== undefined);
  const latest = useRef({ nodes, emptyFrame, setViewport });
  latest.current = { nodes, emptyFrame, setViewport };

  useLayoutEffect(() => {
    if (settled.current || !ready || awaiting) return undefined;
    let cancelled = false;
    let tries = 0;
    const frame = () => {
      if (cancelled) return;
      const box = container.current?.getBoundingClientRect();
      const { width: paneWidth, height: paneHeight } = flow.getState();
      // What the canvas has measured where the element says nothing yet.
      const width = box?.width || paneWidth;
      const height = box?.height || paneHeight;
      if ((width === 0 || height === 0) && tries++ < SIZE_TRIES) {
        requestAnimationFrame(frame);
        return;
      }
      settled.current = true;
      const { nodes: held, emptyFrame: sheet, setViewport: put } = latest.current;
      if (width > 0 && height > 0) {
        // In the room the dock and the key leave, read off the board as it is drawn.
        const element = container.current;
        const rooms = element ? canvasRooms(element) : undefined;
        const viewport = held.length > 0
          ? viewportOverNodes(held, width, height, rooms, sheet)
          : sheet && viewportOverRect(sheet, width, height, rooms);
        if (viewport) put(viewport);
      }
      setFramed(true);
    };
    frame();
    return () => { cancelled = true; };
  }, [ready, awaiting, container, flow]);

  // A text size changed grows or shrinks every card, so the frame chosen for the old
  // size cuts the board off or leaves it small: framed again once the cards have
  // been measured at the new size, two frames on. So is a drawing grown otherwise.
  const scale = useTextScale();
  const drawn = `${scale}|${drawnAs ?? ''}`;
  const framedAt = useRef(drawn);
  useEffect(() => {
    if (!settled.current || framedAt.current === drawn) return undefined;
    framedAt.current = drawn;
    let handle = requestAnimationFrame(() => {
      handle = requestAnimationFrame(() => {
        const box = container.current?.getBoundingClientRect();
        const { width, height, nodes: measured } = flow.getState();
        const w = box?.width || width;
        const h = box?.height || height;
        if (w === 0 || h === 0) return;
        const { emptyFrame: sheet, setViewport: put } = latest.current;
        const rooms = container.current ? canvasRooms(container.current) : undefined;
        const viewport = measured.length > 0 ? viewportOverNodes(measured, w, h, rooms, sheet) : sheet && viewportOverRect(sheet, w, h, rooms);
        if (viewport) put(viewport);
      });
    });
    return () => cancelAnimationFrame(handle);
  }, [drawn, container, flow]);

  useEffect(() => {
    if (!awaiting || framed) return undefined;
    const timer = setTimeout(() => setFramed(true), LAYOUT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [awaiting, framed]);

  return { framed };
}

/** Keeps the canvas's element told how far the reader is, with no render. */
export function useReadingDistance(container: RefObject<HTMLDivElement | null>, wordsFrom?: number): void {
  const flow = useFlowStoreApi();
  const scale = useTextScale();
  useLayoutEffect(() => {
    let last = Number.NaN;
    const apply = (zoom: number) => {
      const element = container.current;
      if (!element || zoom === last || element.dataset.capturing) return;
      last = zoom;
      const said = boardZoomProps(zoom, wordsFrom, scale);
      element.dataset.distance = said['data-distance'];
      element.dataset.labels = said['data-labels'];
      element.toggleAttribute('data-overview', said['data-overview']);
      element.toggleAttribute('data-names', said['data-names']);
      element.toggleAttribute('data-close', said['data-close']);
      element.style.setProperty('--canvas-zoom', said.style['--canvas-zoom']);
      element.style.setProperty('--word-zoom', said.style['--word-zoom']);
      element.style.setProperty('--region-zoom', said.style['--region-zoom']);
    };
    apply(flow.getState().transform[2]);
    return flow.subscribe((state) => apply(state.transform[2]));
  }, [flow, container, wordsFrom, scale]);
}

/**
 * A picture is drawn at its own size, whatever the window's zoom: the capture
 * inlines what is computed, so the canvas is told so for as long as it takes.
 */
export function atFullSize(element: Element | null | undefined): () => void {
  const canvas = element?.closest<HTMLElement>('[data-distance]');
  if (!canvas) return () => undefined;
  const { distance, labels } = canvas.dataset;
  const looks = ['data-overview', 'data-names', 'data-close'].filter((look) => canvas.hasAttribute(look));
  const zoom = canvas.style.getPropertyValue('--canvas-zoom');
  const region = canvas.style.getPropertyValue('--region-zoom');
  canvas.dataset.capturing = 'true';
  canvas.dataset.distance = 'middle';
  canvas.dataset.labels = 'words';
  for (const look of looks) canvas.removeAttribute(look);
  canvas.style.setProperty('--canvas-zoom', '1');
  canvas.style.setProperty('--word-zoom', '1');
  canvas.style.setProperty('--region-zoom', '1');
  return () => {
    delete canvas.dataset.capturing;
    if (distance) canvas.dataset.distance = distance;
    if (labels) canvas.dataset.labels = labels;
    for (const look of looks) canvas.toggleAttribute(look, true);
    canvas.style.setProperty('--canvas-zoom', zoom);
    canvas.style.setProperty('--word-zoom', zoom);
    canvas.style.setProperty('--region-zoom', region);
  };
}
