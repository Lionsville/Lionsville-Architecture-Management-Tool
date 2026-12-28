// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The German table, composed the same way as the English one.
 *
 * Each slice is typed from its English sibling, so a missing translation is a
 * compile error in the module that owns the word rather than a surprise here.
 */
import { DE as adapters } from '../adapters/strings/de'
import { DE as providers } from '../providers/strings/de'
import { DE as app } from '../app/strings/de'
import { DE as units } from '../units/strings/de'
import { DE as guidance } from '../guidance/strings/de'
import { DE as organisation } from '../organisation/strings/de'
import { DE as decisions } from '../decisions/strings/de'
import { DE as observations } from '../observations/strings/de'
import { DE as operating } from '../operating/strings/de'
import { DE as roadmap } from '../roadmap/strings/de'
import { DE as documentation } from '../documentation/strings/de'
import { DE as editor } from '../editor/strings/de'
import { DE as common } from './strings/de'
import { DE as model } from '../model/strings/de'
import { DE as platform } from '../platform/strings/de'
import { DE as projects } from '../projects/strings/de'
import { DE as search } from '../search/strings/de'
import { DE as business } from '../business/strings/de'
import { DE as technology } from '../technology/strings/de'
import { DE as people } from '../people/strings/de'
import { DE as comments } from '../comments/strings/de'
import { DE as principles } from '../principles/strings/de'
import { DE as blocks } from '../blocks/strings/de'
import { DE as schematic } from '../schematic/strings/de'
import { DE as widgets } from '../widgets/strings/de'
import { DE as help } from '../help/strings/de'

export const DE = {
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
