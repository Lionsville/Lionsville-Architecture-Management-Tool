// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The English table — and, because it is `as const`, the SCHEMA.
 *
 * Composed, not written. Each module owns the words for the screens it draws and
 * keeps them beside them; this file is the one place that says which modules
 * there are and puts their slices together. `StringKey` is `keyof typeof EN`
 * (see `table.ts`), so the composition decides which keys exist, and
 * `strings.test.ts` refuses two slices that define the same one.
 *
 * English is also the fallback: `t()` reaches for this table when a key is
 * missing elsewhere, and `DEFAULT_TRANSLATE` is bound to it. So a value in any
 * slice is never allowed to be a placeholder or a TODO — it is what somebody
 * will actually read.
 */
import { EN as adapters } from '../adapters/strings/en'
import { EN as providers } from '../providers/strings/en'
import { EN as app } from '../app/strings/en'
import { EN as units } from '../units/strings/en'
import { EN as guidance } from '../guidance/strings/en'
import { EN as organisation } from '../organisation/strings/en'
import { EN as decisions } from '../decisions/strings/en'
import { EN as observations } from '../observations/strings/en'
import { EN as operating } from '../operating/strings/en'
import { EN as roadmap } from '../roadmap/strings/en'
import { EN as documentation } from '../documentation/strings/en'
import { EN as editor } from '../editor/strings/en'
import { EN as common } from './strings/en'
import { EN as model } from '../model/strings/en'
import { EN as platform } from '../platform/strings/en'
import { EN as projects } from '../projects/strings/en'
import { EN as search } from '../search/strings/en'
import { EN as business } from '../business/strings/en'
import { EN as technology } from '../technology/strings/en'
import { EN as people } from '../people/strings/en'
import { EN as comments } from '../comments/strings/en'
import { EN as principles } from '../principles/strings/en'
import { EN as blocks } from '../blocks/strings/en'
import { EN as schematic } from '../schematic/strings/en'
import { EN as widgets } from '../widgets/strings/en'
import { EN as help } from '../help/strings/en'

export const EN = {
  ...adapters,
  ...providers,
  ...app,
  ...units,
  ...guidance,
  ...organisation,
  ...decisions,
  ...observations,
  ...operating,
  ...roadmap,
  ...documentation,
  ...editor,
  ...common,
  ...model,
  ...platform,
  ...projects,
  ...search,
  ...business,
  ...technology,
  ...people,
  ...comments,
  ...principles,
  ...blocks,
  ...schematic,
  ...widgets,
  ...help,
} as const
