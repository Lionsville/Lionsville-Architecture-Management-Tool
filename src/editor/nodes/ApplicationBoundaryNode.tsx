// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { memo, useContext } from 'react';
import { useStrings } from '../../i18n/LanguageContext';
import { CanvasName } from '../../widgets/kit/Card';
import { PageState } from '../../widgets/kit/PageState';
import { Zone } from '../../widgets/kit/Zone';
import { ContainerBoardContext } from '../canvas/containerBoard';
import { iconSlotSize, NodeIcon, NodeShell } from './NodeShell';
import { lifecycleWord } from './LifecycleBadge';
import type { ElementNodeProps } from './nodeData';

/**
 * On a container diagram, the application itself renders as the C4 boundary: the kit's
 * dashed zone, with its name first and top left, since it names what is being looked
 * at. It is a real node (selectable, and lines from the context attach to its sides) but
 * sits behind everything by a negative z-index set in graph building.
 *
 * Its phase is said in its head after its type, at the head's size: in the shell's corner
 * it was scaled for the zoom twice and lay over the type at the diagram's opening zoom.
 *
 * Its own logo belongs on the frame around it. It takes no resizer, as the diagram sizes
 * it, and no selection ring: it recolours its edge instead, because a ring round a whole
 * diagram would read as a frame round the containers.
 *
 * The inside lets the pointer through, to the containers and to the lines between them,
 * which it is drawn over: the head and the rim along its edge are what take a hover or a
 * press (board.css). The handles are the shell's, outside the zone. Empty, the inside says
 * what goes here and offers the first step.
 */
export const ApplicationBoundaryNode = memo(function ApplicationBoundaryNode({
  data,
  selected,
}: ElementNodeProps) {
  const { t } = useStrings();
  const { element } = data;
  return (
    <NodeShell
      element={element}
      selected={selected}
      readOnly={data.readOnly}
      showLifecycle={data.showLifecycle}
      phase={data.phase}
      selectionRing={false}
      lifecycleBadge={false}
    >
      <Zone
        kind="boundary"
        name={element.name}
        nameAs={<CanvasName text={element.name} />}
        className="lv-boundary"
        data-testid="boundary-fill"
        data-selected={selected || undefined}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', ...(element.accentColor ? { '--zone-edge': element.accentColor } as React.CSSProperties : {}) }}
        headProps={{ style: { pointerEvents: 'auto', width: 'fit-content' }, ...{ 'data-testid': 'boundary-title' } as object }}
        aside={(
          <>
            <NodeIcon element={element} size={iconSlotSize(element, 16)} />
            {`[${t(data.c4Inner ? 'c4.container' : 'c4.application')}]`}
            {data.showLifecycle && lifecycleWord(data.phase ?? element.lifecycle, t)}
          </>
        )}
      >
        {data.c4Empty && <EmptyBoundary name={element.name} inner={data.c4Inner === true} />}
      </Zone>
      {RIM_SIDES.map((side) => <div key={side} className="lv-boundary__rim" data-side={side} data-testid={`boundary-rim-${side}`} />)}
    </NodeShell>
  );
});

/** Its edge, a strip a side: with the head, all of the box that takes the pointer (board.css). */
const RIM_SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** What a new diagram is for and its first step, where a person can take it. Holds its size, as the name does. */
function EmptyBoundary({ name, inner }: { name: string; inner: boolean }) {
  const { t } = useStrings();
  const { onAddContainer } = useContext(ContainerBoardContext);
  return (
    // Its press is its own: the node under it would otherwise take it as selecting the application.
    <div className="lv-boundary__empty nodrag nopan" data-testid="empty-boundary" onClick={(event) => event.stopPropagation()}>
      <PageState
        state="empty"
        compact
        title={t('c4.emptyTitle', { name })}
        body={onAddContainer ? t(inner ? 'c4.emptyInnerHow' : 'c4.emptyHow', { name }) : t(inner ? 'c4.emptyInnerRead' : 'c4.emptyRead')}
        {...(onAddContainer ? { action: { label: t(inner ? 'c4.emptyInnerAdd' : 'c4.emptyAdd'), onPress: onAddContainer, dataGuide: 'board.addContainer' } } : {})}
      />
    </div>
  );
}
