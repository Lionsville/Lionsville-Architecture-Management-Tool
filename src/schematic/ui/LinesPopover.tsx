// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The lines behind an arrow: what joins what, what it is called and how it is
 * carried, one to a row. The same list says what was not drawn, arrow by arrow.
 */
import { useId } from 'react'
import { useStrings } from '../../i18n/LanguageContext'
import type { ElementId } from '../../model/types'
import { Button } from '../../widgets/kit/Button'
import { SurfacePopover } from '../../widgets/kit/Surface'
import type { SchematicFlow, SchematicLine } from '../types'

export type LinesAsked = {
  anchor: HTMLElement
  heading: string
  /** Said under the heading. */
  about?: string
  flows: readonly SchematicFlow[]
}

function Line({ line }: { line: SchematicLine }) {
  const { t } = useStrings()
  const ends = t(line.both ? 'schematic.lineBothWays' : 'schematic.lineOneWay', { source: line.source, target: line.target })
  const said = [line.label, line.protocol && `[${line.protocol}]`].filter(Boolean).join(' ')
  return (
    <li className="lv-schematic-lines__line">
      <span className="lv-schematic-lines__ends">{ends}</span>
      {said && <span className="lv-schematic-lines__said">{said}</span>}
    </li>
  )
}

export function LinesPopover({ asked, onClose, onShow }: {
  asked: LinesAsked | undefined
  onClose: () => void
  /** Show these on the board they come from. */
  onShow?: (ids: ElementId[]) => void
}) {
  const { t } = useStrings()
  const heading = useId()
  if (!asked) return null
  const lines = asked.flows.flatMap((flow) => flow.lines)
  return (
    <SurfacePopover
      open
      anchorEl={asked.anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { role: 'dialog', 'aria-labelledby': heading } as object }}
    >
      <div className="lv-schematic-lines">
        <h3 id={heading} className="lv-schematic-lines__heading">{asked.heading}</h3>
        {asked.about && <p className="lv-schematic-lines__about">{asked.about}</p>}
        <ul className="lv-schematic-lines__list" tabIndex={0} aria-labelledby={heading}>
          {lines.map((line) => <Line key={line.relationId} line={line} />)}
        </ul>
        {onShow && (
          <Button size="small" onClick={() => { onClose(); onShow([...new Set(lines.flatMap((line) => [line.sourceId, line.targetId]))]) }}>
            {t('schematic.showOnBoard')}
          </Button>
        )}
      </div>
    </SurfacePopover>
  )
}
