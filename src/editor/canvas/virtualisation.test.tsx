// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { placedNodes } from '../../model/placement';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { testTheme } from '../testing/theme';
import { VIRTUALISE_ABOVE, virtualising } from './DiagramCanvas';
import { HostedEditor } from '../testing/editorHost';
import { installFlowMocks } from '../flowTestSetup';
import { syntheticModel } from '../../model/testing/synthetic';
import type { DesignModel } from '../../model/types';

/**
 * Drawing only what is in view, and the one thing that must not be allowed to
 * notice.
 *
 * Everything on the canvas that answers a question about the board — the
 * minimap, the helper lines, a marquee selection, "fit view" — reads the
 * canvas's store, which holds every node whether or not it is drawn. The PNG
 * export is the exception: it captures the viewport ELEMENT, so a board that
 * only draws what is on screen would export what is on screen. That is the
 * failure this file is mostly about, because it is silent — a plausible-looking
 * picture of the wrong thing, on its way into somebody's document.
 */

vi.mock('html-to-image', () => ({
  // Counts what was in the DOM at the moment of capture, which is the whole
  // question. A real rasteriser has nothing to do in jsdom anyway — there is no
  // 2d context and no layout — so the stand-in canvas answers the two things
  // the export asks of it and nothing else.
  toCanvas: vi.fn(async (element: HTMLElement) => {
    captured.push(element.ownerDocument.querySelectorAll('.lv-flow__node').length);
    return {
      width: 10,
      height: 10,
      getContext: () => null,
      toBlob: (give: (blob: Blob) => void) => give(new Blob([], { type: 'image/png' })),
    } as unknown as HTMLCanvasElement;
  }),
}));

const captured: number[] = [];

beforeAll(() => installFlowMocks());
afterEach(() => { cleanup(); captured.length = 0; });

/**
 * A landscape past the threshold, on one board. The boxes are the point and
 * the lines are not: every test here counts boxes, and a line is one more
 * component to mount on every render without changing any count.
 */
const big = syntheticModel({
  elements: 230, connections: 40, diagrams: 2, descriptionBytes: 120, decisions: 0, seed: 9,
}) as DesignModel;

function renderEditor(model: DesignModel, activeDiagramId: string) {
  return render(
    <ThemeProvider theme={testTheme}>
      <div style={{ width: '1200px', height: '800px' }}>
        <HostedEditor model={model} activeDiagramId={activeDiagramId} />
      </div>
    </ThemeProvider>,
  );
}

const drawn = () => document.querySelectorAll('.lv-flow__node').length;

/**
 * Mounting a couple of hundred real node components is seconds of work in
 * jsdom, and the default one-second wait is a coin toss for it when the rest of
 * the suite is running beside this file.
 */
const SLOWLY = { timeout: 30_000 };

describe('the rule', () => {
  it('leaves a board anybody arranged by hand alone', () => {
    expect(virtualising(30)).toBe(false);
    expect(virtualising(VIRTUALISE_ABOVE)).toBe(false);
  });

  it('draws only what is in view once a board is an inventory', () => {
    expect(virtualising(VIRTUALISE_ABOVE + 1)).toBe(true);
  });

  it('never leaves a box out while something is reading the DOM', () => {
    expect(virtualising(5_000, true)).toBe(false);
  });
});

/** A board the threshold leaves alone, out of the same generator. */
const small = syntheticModel({
  elements: 30, connections: 20, diagrams: 2, descriptionBytes: 120, decisions: 0, seed: 11,
}) as DesignModel;

describe('what the board asks the canvas to draw', () => {
  it('draws every box on a board anybody arranged by hand', async () => {
    renderEditor(small, 'landscape');
    await waitFor(() => expect(drawn()).toBe(placedNodes(small.diagrams[0]).length), SLOWLY);
  }, SLOWLY.timeout);

  // One board for both halves: the capture is only worth asking about on a
  // board that draws fewer boxes than it has, so the test says that first.
  it('draws fewer than all of them once a board is past the threshold, and captures the whole board anyway', async () => {
    // What the viewport actually holds is not a question jsdom can answer — it
    // has no layout, so the canvas sees a board at the origin and a window of
    // nothing much. So this asserts the decision rather than the arithmetic:
    // past the threshold the board hands the canvas `onlyRenderVisibleElements`
    // and stops drawing boxes it was told are off screen. Whether the right
    // ones are on screen is the canvas's business and a browser's.
    renderEditor(big, 'landscape');
    await waitFor(() => expect(drawn()).toBeGreaterThan(0), SLOWLY);
    // It opens with all of it in the window (ADR-0053), so there is nothing to leave out until somebody comes closer.
    fireEvent.click(screen.getByTestId('zoom-home'));
    await waitFor(() => expect(drawn()).toBeLessThan(placedNodes(big.diagrams[0]).length), SLOWLY);
    const downloads = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.click(screen.getByTestId('board-export'));

    // A board this size is tens of megapixels, so the dialog says so and its
    // button asks to go anyway. The preview is the first capture, and it
    // already has to see every box: it is drawn by the export's own code.
    const go = await screen.findByRole('button', { name: 'Save anyway' }, SLOWLY);
    await waitFor(() => expect(captured.length).toBeGreaterThan(0), SLOWLY);
    expect(downloads).not.toHaveBeenCalled();
    fireEvent.click(go);

    await waitFor(() => expect(downloads).toHaveBeenCalledTimes(1), SLOWLY);
    expect(captured.every((count) => count === placedNodes(big.diagrams[0]).length)).toBe(true);
    downloads.mockRestore();
  }, SLOWLY.timeout);

  it('does not export a board the user decided against', async () => {
    renderEditor(big, 'landscape');
    await waitFor(() => expect(drawn()).toBeGreaterThan(0), SLOWLY);
    const downloads = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.click(screen.getByTestId('board-export'));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }, SLOWLY));

    await waitFor(
      () => expect((screen.getByTestId('board-export') as HTMLButtonElement).disabled)
        .toBe(false),
      SLOWLY,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(downloads).not.toHaveBeenCalled();
    downloads.mockRestore();
  }, SLOWLY.timeout);
});
