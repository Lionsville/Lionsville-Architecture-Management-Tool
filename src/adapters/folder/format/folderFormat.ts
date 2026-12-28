// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A scope as a folder of files, and back.
 *
 * ADR-0003: the working copy is text a person can read and git can diff, one
 * document per thing that changes independently. This file is that format —
 * pure, so the rules can be tested without a filesystem, and the only place
 * that knows the layout:
 *
 * ```
 * scope.json                        what it is called and what it holds
 * model.json                        elements and relations
 * diagrams/<id>.json                what a view is, and what is on it
 * diagrams/<id>.geometry.json       where its elements ended up
 * diagrams/<id>.drawio              a drawing's XML, uncompressed; no geometry file
 * docs/<elementId>.md               an element's description, as prose
 * decisions/[<subjectId>/]NNNN-<slug>.md
 * transitions/NNNN-<slug>.md        a plan, its window and what it touches
 * observations/NNNN-<slug>.md       what was seen, and its dated history
 * observations/causes/NNNN-<slug>.md  what lies behind it, and what it explains
 * observations/solutions/NNNN-<slug>.md    what is done about it, and how far it got
 * observations/experiments/NNNN-<slug>.md  what was tried to find out whether it works
 * _operating/<list>.json            the operating model, one file per list (ADR-0036)
 * _assignments/assignments.json     who holds which role in which unit here (ADR-0036)
 * _checks/marks.json                the findings about this scope marked as intended (ADR-0036, amended)
 * _comments/<kind>-<id>.json        the comments on one record, oldest first (ADR-0037)
 * _principles/NNNN-<slug>.md        an architecture principle, its aspects and groups (ADR-0041)
 * _principles/groups.json           the scope's groups of principles, in order (ADR-0041)
 * _citations/<kind>-<id>.json       the principles one record cites (ADR-0041 §7)
 * _evaluations/<scope>~<block>.json this scope's evaluation of a building block (ADR-0043 §4)
 * images/<file>.png | .jpg | .svg   pictures the documents show
 * images/.drawings/<digest>.svg    a drawing's picture, named by its content address
 * logos/<key>.svg | .png            uploaded marks, as images
 * <child>/                          a scope under this one: the same files again
 * ```
 *
 * **One document shape, nested.** That is what format 5 is (ADR-0012 §1): a
 * folder holding a `scope.json` is a scope, and the folders inside it that hold
 * one are the scopes under it. `project.json` and `group.json` are gone, and
 * with them the difference between a thing that could hold a landscape and a
 * thing that could only hold a name. This file knows nothing about a child: a
 * scope's own files are the ones listed above, and whoever walks the tree
 * decides where one scope ends and the next begins.
 *
 * **The file says what the model says**, which is what format 4 brought and
 * format 5 keeps: a writer and a reader that name the same fields the model
 * does, so a person reading `model.json` is reading the model.
 * `adapters/folder/format/migrate3to4.ts` and `adapters/folder/format/migrate4to5.ts` are the last readers
 * of the formats before it, and the only places that still know those
 * spellings.
 *
 * **Layout is separate from the model** and that is the split the format is
 * for (ADR-0012 §6). A drag rewrites one `.geometry.json`; a rename rewrites
 * one definition and no coordinates; a deleted geometry file means "not laid
 * out yet" — and, since format 4, the view is laid out again from a membership
 * list that is still complete, because what is ON a view is the definition's.
 *
 * **What the format normalises, deliberately.** Elements, relations, members
 * and routes are written in id order, because two people adding an
 * element to the same landscape should not both append to the same line. Order
 * is kept only where it is a decision somebody made: the diagram list, which is
 * the order of the tabs, and it is written out in `scope.json`. Decisions are
 * read back in number order within each list, which is the order the page shows
 * them in. And a model carrying an empty `decisions` array comes back without
 * the key, because "no decisions" is a folder with no decision files in it and
 * there is nowhere to write the difference. Everything else round-trips
 * exactly, including the absent-versus-empty distinction on a diagram's routes.
 */
import { aspectScale, aspectScalesRefusal } from '../../../model/aspectScale'
import type { AspectScale } from '../../../model/aspectScale'
import { isTopicLinkList } from '../../../projects/topics'
import type { TopicLink } from '../../../projects/topics'
import { ADR_STATUSES } from '../../../model/adr'
import type { Adr } from '../../../model/adr'
import type {
  AspectConfigEntry, DesignDiagram, DesignElement, DiagramGroup, DiagramLine, DiagramMember,
  DomainGroupRect, DrawingLink, Geometry, NodeGeometry, PlatformArchetype, Relation, RouteGeometry, UploadedLogo,
} from '../../../model'
import { imageMediaType, isImageFile } from '../../../model/documentImage'
import { isImageName } from '../../../model/imageName'
import type { HostModel } from '../../../model/hostModel'
import type { Transition } from '../../../model/transition'
import type { Cause, Experiment, Observation, Solution } from '../../../model/observation'
import { WORKING_FILE_TYPE } from '../../../model/hostModel'
import { SCOPE_FILE, SCOPE_FORMAT_VERSION } from './scopeHeader'
import type { PosterCell, PosterItemPlace } from '../../../model/types'
import { slug } from '../../../model/keys'
import { adrFileText, adrFromFile, adrPath, DECISIONS_FOLDER } from './adrFile'
import {
  TRANSITIONS_FOLDER, transitionFileText, transitionFromFile, transitionPath,
} from './transitionFile'
import {
  causesAsSaid, CAUSES_SUBFOLDER, causeFileText, causeFromFile, causePath, EXPERIMENTS_SUBFOLDER, experimentFileText,
  experimentFromFile, experimentPath, OBSERVATION_SUBFOLDERS, OBSERVATIONS_FOLDER, observationFileText,
  observationFromFile, observationPath, SOLUTIONS_SUBFOLDER, solutionFileText, solutionFromFile, solutionPath,
} from './observationFile'
import { OPERATING_FILES, OPERATING_FOLDER, operatingFileUnreadable, operatingFiles, operatingFrom } from './operatingFile'
import {
  ASSIGNMENT_FILES, ASSIGNMENTS_FOLDER, assignmentFileUnreadable, assignmentFiles, assignmentsFrom,
} from './assignmentFile'
import { CHECK_MARK_FILES, CHECKS_FOLDER, checkMarkFileUnreadable, checkMarkFiles, checkMarksFrom } from './checkMarkFile'
import { CITATIONS_FOLDER, citationFiles, citationFileUnreadable, citationsFrom, isCitationsPath } from './citationFile'
import { EVALUATIONS_FOLDER, evaluationFiles, evaluationFileUnreadable, evaluationsFrom, isEvaluationPath } from './evaluationFile'
import {
  isPrinciplePath, PRINCIPLE_LIST_FILES, principleFiles, principleGroupFiles, principleGroupsFrom, principleGroupsUnreadable,
  PRINCIPLES_FOLDER, principlesFrom,
} from './principleFile'
import { COMMENTS_FOLDER, commentFileUnreadable, commentFiles, commentsFrom, isThreadPath } from './commentFile'
import { dataUrl, readDataUrl } from '../../../projects/dataUrl'
import { markdownBody, markdownFile } from './fileText'
import { parseJson, stableJson, textFromBytes } from '../../../projects/text'
import { isLinkList } from '../../../projects/links'
import type { RecordLink } from '../../../projects/links'
import { isScopeKind, resolveActive } from '../../../projects/scope'
import type { CarriedDrawingPicture, CarriedImage, ScopeKind, ScopeSnapshot, ScopeSummary } from '../../../projects/scope'
import { drawingPictureAddresses } from '../../../model/drawing'
import { drawingPictureAddress, drawingPictureFile } from './imageLibrary'
import { scopePathLabel } from '../../../projects/scopePath'
import type { ScopePath } from '../../../projects/scopePath'

/**
 * One file in the folder. Text unless it is a bitmap — a PNG has no honest
 * text form, and base64 in a file called `.png` would fool every image viewer
 * on the machine.
 */
export type FolderFile = { path: string; text: string } | { path: string; bytes: Uint8Array }

export { SCOPE_FILE }
export const MODEL_FILE = 'model.json'
export const DIAGRAMS_FOLDER = 'diagrams'
export const DOCS_FOLDER = 'docs'
export const LOGOS_FOLDER = 'logos'
export const IMAGES_FOLDER = 'images'
export { DECISIONS_FOLDER, TRANSITIONS_FOLDER, OBSERVATIONS_FOLDER, OPERATING_FOLDER, ASSIGNMENTS_FOLDER, CHECKS_FOLDER, COMMENTS_FOLDER, PRINCIPLES_FOLDER, CITATIONS_FOLDER, EVALUATIONS_FOLDER }

/**
 * The folders a scope's own files live in — which is also the list of names a
 * child scope may not take (`scopePath.ts`), because a folder cannot be both.
 *
 * Named here because this is the file that decides what goes where, and read by
 * whoever walks a tree: descending into one of these is reading a scope's own
 * files, and descending into anything else is leaving the scope.
 */
export const SCOPE_FOLDERS: readonly string[] = [
  DIAGRAMS_FOLDER, DOCS_FOLDER, DECISIONS_FOLDER, TRANSITIONS_FOLDER, OBSERVATIONS_FOLDER, IMAGES_FOLDER,
  LOGOS_FOLDER, OPERATING_FOLDER, ASSIGNMENTS_FOLDER, CHECKS_FOLDER, COMMENTS_FOLDER, PRINCIPLES_FOLDER, CITATIONS_FOLDER,
  EVALUATIONS_FOLDER,
]

/** The files of the three folders that hold one JSON list each (ADR-0036). */
const LIST_FILES: readonly string[] = [...OPERATING_FILES, ...ASSIGNMENT_FILES, ...CHECK_MARK_FILES, ...PRINCIPLE_LIST_FILES]

/**
 * 6, and the same 6 as the working file's version — a `.lvarch` is a folder in
 * a zip, so there is one number for one shape rather than two that have to be
 * kept in step.
 *
 * It turned from 4 when the three records became one (ADR-0012 §1), as it
 * turned from 3 when the model stopped fitting in it. The rule is at the top of
 * `docs/plan-2.0.0.md`: 2.x breaks the format as often as the model needs it
 * to, as long as every older version opens and migrates.
 *
 * **6 is 5, with children allowed in the container.** A scope's own folder did
 * not change by one file: what changed is that a `.lvarch` may now hold the
 * scopes filed under the one at its top (ADR-0018), where before it held
 * exactly one. So {@link readableHeader} reads both as they stand and there is
 * no fold between them — a 5 IS a 6 that has no children in it.
 *
 * The number still has to turn, and this is the case the version exists for. A
 * build that reads 5 and no more, handed a tree, would read the scope at the
 * top, see nothing it recognised beside it, and save that back over a working
 * directory — dropping every scope under it without a word. Refusing to open is
 * the honest answer, and the version in the root's `scope.json` is the only
 * place such a build can learn to give it.
 *
 * **7 is 6, with `observations/` beside the other folders** (ADR-0021). The
 * same shape of change: a build that reads 6 and no more would open a 7 and
 * write it back without the observations, so the number turns and the older
 * build refuses instead.
 *
 * **8 is 7, with `solutions/` and `experiments/` under `observations/`**
 * (ADR-0026). A build that reads 7 walks into `causes/` and no further, so it
 * would open an 8 and write it back without them: the number turns again.
 *
 * **9 is 8, with `root: true` on a cause that is a root cause** (ADR-0032 §9).
 * A build that reads 8 would read `RC-0004` as `CA-0004` and write it back
 * without the field — the loss the number exists to refuse. A folder written
 * before reads its root causes off its solutions (`rootsFromSolutions`), and its
 * `shared` is read past and not written.
 *
 * **10 is 9, with a drawing's XML in `diagrams/<id>.drawio`** (ADR-0034). A
 * folder written before reads with no drawings.
 *
 * **11 is 10, with `_operating/` beside the other folders** (ADR-0036): the
 * operating model, kept at the organisation. A build that reads 10 would open
 * an 11 and show, copy and export an organisation with no unit types, roles
 * or responsibilities — a working file it made would carry none — so the
 * number turns and the older build refuses. The folder's name holds an
 * underscore, which no scope's name can, so no tree already has a scope
 * there: a 10 reads as an 11 with no operating model, and nothing moves.
 * The same number brings `_assignments/` into every scope, for the same
 * reason and by the same rule: who holds which role in the scope's units.
 *
 * **12 is 11, with `_checks/` beside the other folders** (ADR-0036, amended
 * 11 October 2026): the findings about the scope that somebody marked as
 * intended. A build that reads 11 would open a 12, list every one of those
 * findings again, and save `_checks/` away without knowing it was there — so
 * the number turns, and a 3.6.0 build refuses the folder instead. Format 11
 * is already public, so what it means is not changed after the fact. The
 * folder's name holds an underscore, as the other two do: an 11 is a 12 with
 * nothing marked, and the pass that brings it up moves no scope.
 *
 * **13 is 12, with comments, observations that move or are bright spots, and
 * reporting lines** — one turn for three records (ADR-0037, ADR-0038,
 * ADR-0039). A scope keeps the comments on its records in `_comments/`, one
 * file per record commented on, `_comments/<kind>-<id>.json`, holding that
 * record's thread oldest first. An observation may say `bright: true`, and
 * its history may hold a `moved` event (the observation went to another
 * scope, and this one is its tombstone) or a `movedIn` event (it came from
 * one). A unit type's slot in `_operating/` may say `reportsTo`, and a unit
 * may say `reportingLines`. A build that reads 12 would show a scope without
 * its threads and save `_comments/` away, read a tombstone as a live record —
 * the same observation twice, in two scopes — and drop `bright`, `reportsTo`
 * and `reportingLines` on its way back: so the number turns, and a 3.6 build
 * refuses the folder instead. Format 12 is already public, so what it means
 * is not changed after the fact. `_comments/` holds an underscore as the other
 * three do, and every addition is optional: a 12 is a 13 with no comments, no
 * bright spots, nothing moved and no reporting lines, and the pass that brings
 * it up moves no scope.
 *
 * **14 is 13, with a holder's own reporting lines** (ADR-0039, amended 17
 * October 2026): an assignment in `_assignments/assignments.json` may say
 * `reportsTo`, a list of lines to a role in a unit — or to one holder of it
 * there, by register id — each solid or dotted and dated; and a unit's own
 * line in `model.json` may name that one holder too (`to.person`). A build
 * that reads 13 reads an assignment field by field and would
 * drop them on its way back — the person would report where the model says
 * again after somebody else's save, with nobody having said so — and would
 * read a unit's line to one holder as a line to all of them; so the
 * number turns, and a 3.7.2 build refuses the folder instead. Format 13 is
 * already public, so what it means is not changed after the fact. The field
 * is optional: a 13 is a 14 in which nobody has a line of their own, and the
 * pass that brings it up moves no scope and rewrites nothing but the headers.
 *
 * **15 is 14, with what release 3.8.0 keeps** (ADR-0038, amended; ADR-0041;
 * ADR-0042; ADR-0043), one turn for all of it: an observation's `tone` in
 * place of `bright`, and who recorded it (`recordedBy`, with its account, its
 * entry and its agent). A build that reads 14 would read a neutral
 * observation as a problem and drop who recorded it on its way back, so the
 * number turns and a 3.7.5 build refuses the folder instead. Every addition is
 * optional: a 14 is a 15 in which a bright spot says `bright`, which reads as
 * the tone, every other observation is neutral and nobody is said to have
 * recorded anything, and the pass that brings it up rewrites the headers and
 * nothing else.
 *
 * **16 is 15, with who recorded it held without a name** (ADR-0038, amended 7
 * November 2026): an observation recorded by a register entry says
 * `recordedByPerson:` and no `recordedBy:`, because the name is the register's to
 * forget. A build that reads 15 reads no `recordedBy:` as nobody and drops the
 * entry, the account and the agent on its way back, so a record would lose who
 * recorded it after somebody else's save with nobody having said so; so the number
 * turns, and a 3.8.1 build refuses the folder instead. Format 15 is already public,
 * so what it means is not changed after the fact. A 15 is a 16 whose records still
 * hold both, and the pass that brings it up rewrites the headers and nothing else:
 * the name they kept stays in the files, and is not read where an entry answers.
 */
export { SCOPE_FORMAT_VERSION }

/** The versions of a scope's own folder this build reads without folding. *
 * **17 adds what the owner decided for 4.0.0**, each absent on everything older:
 * a function's `ratings` and the root header's `aspectScales` (ADR-0046),
 * `certainty` on an element and a relation (ADR-0047), an observation's `noted`
 * and its two events (ADR-0038, amended), and an assignment's `endedByLeaving`
 * (ADR-0036, amended). An application's owner stays in its two keys and is read
 * as one (`model/ownerField.ts`). A 16 is a 17 that says none of them, so the
 * pass rewrites the headers and nothing else; a 16 reader would drop all of it
 * on its way back, so it refuses a 17.
 *
 * **18 adds the elements an observation is about** (ADR-0032, amended 22
 * November 2026): `about:` in its front matter, a row per element id, absent
 * where it names none. A 17 is an 18 whose observations name none, so the
 * pass rewrites the headers and nothing else; a 17 reader would drop the rows
 * on its way back, so it refuses an 18.
 *
 * **19 adds what a role and its duties say at length** (ADR-0052): a role's
 * `description`, and a duty's `alsoResponsible`, `certainty` and `source` in
 * `_operating/roles.json`, each absent where nothing is said. An 18 is a 19
 * that says none of them, so the pass rewrites the headers and nothing else;
 * an 18 reader would drop them on its way back, so it refuses a 19.
 *
 * **20 adds where an application's layers stand** (ADR-0053): `categories` on an
 * element in `model.json`, a name and a row each, absent where nobody has said. A
 * 19 is a 20 that says none, so the pass rewrites the headers and nothing else; a
 * 19 reader would drop them on its way back, so it refuses a 20.
 */
const READABLE_SCOPE_VERSIONS: readonly number[] = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

/**
 * The second half of a view's pair of files: where it ended up.
 *
 * Named rather than spelled twice, because two readers have to agree about it —
 * this file's, and the one that lists a folder's diagrams and has to tell a
 * definition from its geometry.
 */
export const GEOMETRY_SUFFIX = '.geometry.json'

/** A drawing's XML, beside its definition. Uncompressed text. */
export const DRAWIO_SUFFIX = '.drawio'

/** The first scope format that keeps a drawing. An older folder is read without them. */
const DRAWING_FORMAT = 10

/** What may stand as a file name without escaping, quoting or surprising an OS. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function safeName(id: string, taken: Set<string>): string {
  const base = SAFE_NAME.test(id) ? id : slug(id)
  let name = base
  let n = 2
  while (taken.has(name.toLowerCase())) name = `${base}-${n++}`
  taken.add(name.toLowerCase())
  return name
}

/**
 * Where an element's description is filed as prose, or nowhere.
 *
 * Only when the element's id can BE the file name — nothing else maps the file
 * back to the element. Any other element keeps its description in `model.json`,
 * where it is at least safe. Said once, here, so the writer and anybody asking
 * "which file is this description" (`historyPath.ts`) cannot disagree.
 */
export function descriptionPath(elementId: string): string | undefined {
  return SAFE_NAME.test(elementId) ? `${DOCS_FOLDER}/${elementId}.md` : undefined
}

/**
 * The file stem each diagram is written under, by id.
 *
 * Order matters and is the model's: two ids that slug to the same name are
 * told apart by who came first, so the stems are only right when worked out
 * over the whole list, which is why this is a map and not a function of one id.
 */
export function diagramStems(diagrams: readonly { id: string }[]): Map<string, string> {
  const taken = new Set<string>()
  return new Map(diagrams.map((diagram) => [diagram.id, safeName(diagram.id, taken)]))
}

function byPath(a: FolderFile, b: FolderFile): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

function byId<T extends { id: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** The same rule for the two lists keyed by a relation rather than by an id. */
function byRelation<T extends { relationId: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => (a.relationId < b.relationId ? -1 : a.relationId > b.relationId ? 1 : 0))
}

const LOGO_EXTENSIONS: Record<string, string> = { 'image/svg+xml': 'svg', 'image/png': 'png' }
const LOGO_MEDIA_TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png' }

/**
 * What `scope.json` carries. Written by this file, read by this file.
 *
 * ADR-0012 §1 sketches this shape without `activeDiagramId`; it is kept,
 * because which tab was open is something the folder has always remembered and
 * dropping it would send every reopen back to the first diagram. Whether that
 * belongs to the document or to the person is a question for the screen that
 * replaces the picker, not for the format turn.
 */
type ScopeFile = {
  type: string
  version: number
  /** What this scope is called: the document's name and the scope's, one field. */
  name: string
  /** A word for a screen to show (ADR-0012 §1). Absent is ordinary. */
  kind?: ScopeKind
  /** Its type from the operating model, a unit type's id (ADR-0036, amended 17 October 2026). Absent is ordinary. */
  unitTypeId?: string
  /** Who a drawing here is made out to. Absent = the nearest ancestor's. */
  client?: string
  description?: string
  links?: RecordLink[]
  /** Where it is relevant, as a topic (ADR-0042 §1): dated links, ended ones kept. */
  relevantTo?: TopicLink[]
  activeDiagramId: string
  /** Diagram ids in tab order — the one list whose order is a decision. */
  diagrams: string[]
  defaults?: { author?: string; aspectConfig?: AspectConfigEntry[] }
  /** The organisation's numeric scales (ADR-0046, format 17): on the root scope's header, where one is said. */
  aspectScales?: AspectScale[]
  logos?: { key: string; label: string; file?: string; url?: string }[]
  /**
   * What an imported interchange document carried and this tool does not use,
   * kept so the export can hand it back unchanged. In one place rather than
   * spread through the model, because that is all it is: the import's luggage.
   */
  interchange?: { formatVersion?: unknown; adrLinks?: unknown[] }
}

/**
 * One diagram, as the two files it owns: what it IS, and where its elements
 * ended up.
 *
 * Named separately from {@link projectFiles} because this pair is the unit that
 * changes on its own — a drag rewrites the placements and nothing else, and a
 * store that means to write only what moved needs the format to have a word for
 * it. `name` is the file stem, which is the diagram's id wherever the id can be
 * a file name.
 */
export function diagramFiles(diagram: DesignDiagram, name = diagram.id): FolderFile[] {
  if (diagram.kind === 'drawing') return drawingFiles(diagram, name)
  const { members, groups, lines, geometry, ...definition } = diagram
  const laid = geometry ?? { nodes: [] }
  return [
    {
      path: `${DIAGRAMS_FOLDER}/${name}.json`,
      text: stableJson({
        ...definition,
        members: byId(members),
        ...(groups !== undefined ? { groups: byId(groups) } : {}),
        ...(lines !== undefined ? { lines: byRelation(lines) } : {}),
      }),
    },
    // Always written, even empty: a diagram that has no geometry file is one
    // whose file was deleted, and that has to mean "lay it out again" rather
    // than "nothing has coordinates", which is a thing a diagram can genuinely
    // be. What is ON the view survives that deletion either way — it is in the
    // definition, which is the point of the split.
    {
      path: `${DIAGRAMS_FOLDER}/${name}${GEOMETRY_SUFFIX}`,
      text: stableJson({
        ...(laid.needsLayout ? { needsLayout: laid.needsLayout } : {}),
        ...(laid.canvas !== undefined ? { canvas: laid.canvas } : {}),
        ...(laid.zones !== undefined ? { zones: laid.zones } : {}),
        nodes: byId(laid.nodes),
        ...(laid.groups !== undefined ? { groups: byId(laid.groups) } : {}),
        ...(laid.routes !== undefined ? { routes: byRelation(laid.routes) } : {}),
        ...(laid.cells !== undefined ? { cells: byId(laid.cells) } : {}),
        ...(laid.items !== undefined ? { items: byId(laid.items) } : {}),
      }),
    },
  ]
}

/**
 * A drawing, as two files: the definition (name, kind, anchor, level, picture,
 * links — not the XML) and the XML itself, uncompressed. No geometry file.
 * An empty drawing still writes the definition; the XML file is there only
 * once the drawing has content, so a drawing that has not been drawn does
 * not grow a file of nothing.
 */
function drawingFiles(diagram: DesignDiagram, name: string): FolderFile[] {
  const { members: _members, groups: _groups, lines: _lines, geometry: _geometry, drawing, ...definition } = diagram
  const picture = drawing?.picture
  const links = drawing?.links
  const files: FolderFile[] = [{
    path: `${DIAGRAMS_FOLDER}/${name}.json`,
    text: stableJson({
      ...definition,
      ...(picture !== undefined ? { picture } : {}),
      ...(links !== undefined ? { links } : {}),
    }),
  }]
  if (drawing) files.push({ path: `${DIAGRAMS_FOLDER}/${name}${DRAWIO_SUFFIX}`, text: drawing.xml })
  return files
}

/**
 * The scope, as files, sorted by path so two saves of the same scope are the
 * same list in the same order.
 *
 * Its own files only. A scope's children are folders beside these, written when
 * they are saved and never as a side effect of their parent.
 */
export function scopeFiles(scope: ScopeSnapshot): FolderFile[] {
  const model = scope.model
  const files: FolderFile[] = []

  const filed = new Set<string>()
  const elements = byId(model.elements).map((element) => {
    const explicit = model.explicitFields?.[element.id]
    const description = element.description
    const page = descriptionPath(element.id)
    if (description !== undefined && page) {
      filed.add(element.id)
      files.push({ path: page, text: markdownFile(description) })
    }
    const { description: _filed, ...rest } = element
    return {
      ...(filed.has(element.id) ? rest : element),
      ...(explicit ? { explicit } : {}),
    }
  })

  files.push({
    path: MODEL_FILE,
    text: stableJson({ elements, relations: byId(model.relations) }),
  })

  const stems = diagramStems(model.diagrams)
  for (const diagram of model.diagrams) {
    files.push(...diagramFiles(diagram, stems.get(diagram.id)))
  }

  for (const adr of model.decisions ?? []) {
    files.push({ path: adrPath(adr), text: adrFileText(adr) })
  }

  for (const transition of model.transitions ?? []) {
    files.push({ path: transitionPath(transition), text: transitionFileText(transition) })
  }

  for (const observation of model.observations ?? []) {
    files.push({ path: observationPath(observation), text: observationFileText(observation) })
  }

  for (const cause of model.causes ?? []) {
    files.push({ path: causePath(cause), text: causeFileText(cause) })
  }

  for (const solution of model.solutions ?? []) {
    files.push({ path: solutionPath(solution), text: solutionFileText(solution) })
  }

  for (const experiment of model.experiments ?? []) {
    files.push({ path: experimentPath(experiment), text: experimentFileText(experiment) })
  }

  files.push(...operatingFiles(model))
  files.push(...assignmentFiles(model))
  files.push(...checkMarkFiles(model))
  files.push(...commentFiles(model))
  files.push(...principleFiles(model))
  files.push(...principleGroupFiles(model))
  files.push(...citationFiles(model))
  files.push(...evaluationFiles(model))

  files.push(...imageFiles(scope.imageLibrary ?? []))
  files.push(...drawingPictureFiles(scope.drawingPictures ?? [], model.diagrams))

  files.push({ path: SCOPE_FILE, text: stableJson(header(scope, files)) })
  return files.sort(byPath)
}

/**
 * The pictures, as files.
 *
 * Unlike the marks, nothing in `scope.json` names these: the file name IS the
 * reference, because that is what the markdown holds (ADR-0009). So there is no
 * list to keep in step with the folder, and a picture somebody drops into
 * `images/` by hand is a picture their documents can use immediately.
 *
 * A picture filed in an image folder (ADR-0031 §3) is a file in a folder of
 * `images/` of the same name — `image:diagrams/context.png` is
 * `images/diagrams/context.png` — as the folder's own library keeps it.
 *
 * An SVG is written as text and everything else as bytes, which is the rule the
 * marks already follow: an SVG is XML and should diff as XML.
 */
function imageFiles(library: readonly CarriedImage[]): FolderFile[] {
  const files: FolderFile[] = []
  const written = new Set<string>()
  for (const image of library) {
    // A name in an image folder is one the library's rule allows, so it
    // cannot climb out of `images/`; a duplicate would be two entries
    // fighting over one path.
    if (!isImageFile(image.file) || (image.file.includes('/') && !isImageName(image.file)) || written.has(image.file)) continue
    const held = readDataUrl(image.url)
    if (!held) continue
    written.add(image.file)
    const path = `${IMAGES_FOLDER}/${image.file}`
    files.push(image.file.toLowerCase().endsWith('.svg')
      ? { path, text: textFromBytes(held.bytes) }
      : { path, bytes: held.bytes })
  }
  return files
}

/**
 * The drawings' pictures, as files named by their content address: each one
 * a drawing in this scope names, and only those — bytes no drawing names any
 * more are not carried. An SVG, so written as text.
 */
function drawingPictureFiles(pictures: readonly CarriedDrawingPicture[], diagrams: readonly { kind: string; drawing?: { picture?: string } }[]): FolderFile[] {
  const named = new Set(drawingPictureAddresses(diagrams))
  const files: FolderFile[] = []
  const written = new Set<string>()
  for (const picture of pictures) {
    const file = drawingPictureFile(picture.address)
    const held = readDataUrl(picture.url)
    if (!file || !held || !named.has(picture.address) || written.has(file)) continue
    written.add(file)
    files.push({ path: `${IMAGES_FOLDER}/${file}`, text: textFromBytes(held.bytes) })
  }
  return files
}

/**
 * The library's pictures and the drawings' pictures a folder holds, each
 * absent rather than empty when there are none, so a scope with no pictures
 * round-trips to exactly the snapshot it came from.
 */
function picturesIn(folder: Folder): Pick<ScopeSnapshot, 'imageLibrary' | 'drawingPictures'> {
  const images = readImages(folder)
  const drawingPictures = readDrawingPictures(folder)
  return {
    ...(images.length ? { imageLibrary: images } : {}),
    ...(drawingPictures.length ? { drawingPictures } : {}),
  }
}

/** The drawings' pictures a folder holds, by the address each file's name says. */
function readDrawingPictures(folder: Folder): CarriedDrawingPicture[] {
  const pictures: CarriedDrawingPicture[] = []
  for (const path of [...folder.keys()].sort()) {
    if (!path.startsWith(`${IMAGES_FOLDER}/`)) continue
    const address = drawingPictureAddress(path.slice(IMAGES_FOLDER.length + 1))
    if (address) pictures.push({ address, url: markFor(folder.get(path)!, 'image/svg+xml') })
  }
  return pictures
}

/** Every picture in the folder, by name, image folders included. The folder is the whole index. */
function readImages(folder: Folder): CarriedImage[] {
  const images: CarriedImage[] = []
  for (const path of [...folder.keys()].sort()) {
    if (!path.startsWith(`${IMAGES_FOLDER}/`)) continue
    const file = path.slice(IMAGES_FOLDER.length + 1)
    // A drawing's picture is no picture of the library (`readDrawingPictures`).
    if (drawingPictureAddress(file) !== undefined) continue
    if (file.includes('/') && !isImageName(file)) continue
    const mediaType = imageMediaType(file)
    if (!mediaType) continue
    images.push({ file, url: markFor(folder.get(path)!, mediaType) })
  }
  return images
}

/**
 * The header, and the marks it names.
 *
 * The mark files are pushed as a side effect of building the list that names
 * them, because the two have to agree: a `logos` entry without its file is a
 * broken mark, and a file nothing names is an orphan.
 */
function header(scope: ScopeSnapshot, files: FolderFile[]): ScopeFile {
  const model = scope.model
  const names = new Set<string>()
  const logos = scope.logoLibrary.map((logo) => {
    const held = readDataUrl(logo.url)
    const extension = held && LOGO_EXTENSIONS[held.mediaType]
    if (!held || !extension) {
      // Not something we can write as an image — a URL somebody typed, or a
      // format this build does not know. It stays in the header as a URL
      // rather than being dropped.
      return { key: logo.key, label: logo.label, url: logo.url }
    }
    const file = `${safeName(logo.key.replace(/^lib:/, '') || 'mark', names)}.${extension}`
    // An SVG is text and is written as text: a mark should diff like the XML it
    // is, and a store that keeps text files as text can leave it alone.
    files.push(extension === 'svg'
      ? { path: `${LOGOS_FOLDER}/${file}`, text: textFromBytes(held.bytes) }
      : { path: `${LOGOS_FOLDER}/${file}`, bytes: held.bytes })
    return { key: logo.key, label: logo.label, file }
  })

  return {
    ...scope.carried,
    type: WORKING_FILE_TYPE,
    version: SCOPE_FORMAT_VERSION,
    name: model.name,
    ...(scope.kind !== undefined ? { kind: scope.kind } : {}),
    ...(scope.unitTypeId !== undefined ? { unitTypeId: scope.unitTypeId } : {}),
    ...(scope.client !== undefined ? { client: scope.client } : {}),
    ...(model.description !== undefined ? { description: model.description } : {}),
    ...(scope.links !== undefined ? { links: scope.links } : {}),
    ...(scope.relevantTo !== undefined ? { relevantTo: scope.relevantTo } : {}),
    activeDiagramId: scope.activeDiagramId,
    diagrams: model.diagrams.map((diagram) => diagram.id),
    ...(model.defaultAuthor !== undefined || model.defaultAspectConfig !== undefined
      ? {
        defaults: {
          ...(model.defaultAuthor !== undefined ? { author: model.defaultAuthor } : {}),
          ...(model.defaultAspectConfig !== undefined ? { aspectConfig: model.defaultAspectConfig } : {}),
        },
      }
      : {}),
    ...(logos.length ? { logos } : {}),
    ...(model.aspectScales?.length ? { aspectScales: model.aspectScales } : {}),
    ...(model.formatVersion !== undefined || model.adrLinks !== undefined
      ? {
        interchange: {
          ...(model.formatVersion !== undefined ? { formatVersion: model.formatVersion } : {}),
          ...(model.adrLinks !== undefined ? { adrLinks: model.adrLinks } : {}),
        },
      }
      : {}),
  }
}

/** The scales a header says, each one that holds together; a hand's mistake is passed over, as a row's is. */
function aspectScalesIn(held: unknown): { aspectScales?: AspectScale[] } {
  if (!Array.isArray(held)) return {}
  const scales = held.flatMap((one: Partial<AspectScale> | null): AspectScale[] => {
    if (!one || typeof one.key !== 'string' || typeof one.label !== 'string') return []
    return [aspectScale(one.key, one.label, one)]
  }).filter((one, at, all) => !aspectScalesRefusal([one]) && all.findIndex((other) => other.key === one.key) === at)
  return scales.length ? { aspectScales: scales } : {}
}

/**
 * Is this a file the format itself writes?
 *
 * The question a store has to be able to answer before it deletes anything. A
 * project folder belongs to the user: a `README.md`, a `.git`, a spreadsheet
 * somebody keeps beside the landscape are all allowed to be there, and a save
 * that tidied them away would be unforgivable. So a store replaces and removes
 * exactly what this grammar matches and leaves the rest of the folder alone.
 *
 * The decision files carry their number in the name for this reason as much as
 * for ordering: `decisions/README.md` does not match, and survives.
 *
 * It is a **grammar and not a list**, which is what lets a superseded file
 * leave a folder: a name this format has stopped writing but that still matches
 * the shape is no longer among the files a save hands over, so the same rule
 * that removes a deleted diagram removes it. The format-4 migration relies on
 * exactly that, and says so (`migrate3to4.ts`).
 *
 * It answers about ONE scope's files, relative to that scope's folder. A file
 * belonging to a scope nested under this one is not this scope's to write or to
 * remove, and does not match — the folder it is in is not one of the six.
 */
export function isFormatPath(path: string): boolean {
  if (path === SCOPE_FILE || path === MODEL_FILE) return true
  const parts = path.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) return false
  const [folder, ...rest] = parts
  const name = rest[rest.length - 1]
  if (folder === DIAGRAMS_FOLDER) return rest.length === 1 && (name.endsWith('.json') || name.endsWith(DRAWIO_SUFFIX))
  if (folder === DOCS_FOLDER) return rest.length === 1 && name.endsWith('.md')
  if (folder === LOGOS_FOLDER) return rest.length === 1 && /\.(svg|png)$/.test(name)
  if (folder === IMAGES_FOLDER) return rest.length >= 1 && isImageFile(name)
  if (folder === DECISIONS_FOLDER) return rest.length <= 2 && /^\d{1,6}-.*\.md$/.test(name)
  if (folder === TRANSITIONS_FOLDER) return rest.length === 1 && /^\d{1,6}-.*\.md$/.test(name)
  if (folder === OBSERVATIONS_FOLDER) {
    if (rest.length === 1) return /^\d{1,6}-.*\.md$/.test(name)
    return rest.length === 2 && OBSERVATION_SUBFOLDERS.includes(rest[0]) && /^\d{1,6}-.*\.md$/.test(name)
  }
  if (folder === OPERATING_FOLDER || folder === ASSIGNMENTS_FOLDER || folder === CHECKS_FOLDER) return LIST_FILES.includes(path)
  if (folder === COMMENTS_FOLDER) return rest.length === 1 && isThreadPath(path)
  if (folder === PRINCIPLES_FOLDER) return isPrinciplePath(path) || PRINCIPLE_LIST_FILES.includes(path)
  if (folder === CITATIONS_FOLDER) return rest.length === 1 && isCitationsPath(path)
  if (folder === EVALUATIONS_FOLDER) return rest.length === 1 && isEvaluationPath(path)
  return false
}

/**
 * Whether a file of the format is bytes rather than text: every picture but
 * an SVG, which is XML and diffs as XML.
 *
 * The one rule for every reader, because the writers already follow it — a
 * picture or a mark is written as the bytes it is. It used to be `.png` alone
 * at every reader, so a JPEG or a WebP written as bytes was read back as text,
 * decoded as UTF-8 and written out again altered: a picture that did not
 * survive a working file or the next save of its scope.
 */
export function isBinaryPath(path: string): boolean {
  const name = path.split('/').pop() ?? path
  return isImageFile(name) && !name.toLowerCase().endsWith('.svg')
}

/** A record of the files, by path, for the readers below. */
type Folder = Map<string, FolderFile>

function folderOf(files: readonly FolderFile[]): Folder {
  return new Map(files.map((file) => [file.path, file]))
}

function textAt(folder: Folder, path: string): string | undefined {
  const file = folder.get(path)
  if (!file) return undefined
  return 'text' in file ? file.text : textFromBytes(file.bytes)
}

function jsonAt(folder: Folder, path: string): Record<string, unknown> | undefined {
  const text = textAt(folder, path)
  if (text === undefined) return undefined
  const parsed = parseJson(text)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : undefined
}

function headerOf(held: Record<string, unknown> | undefined): ScopeFile | undefined {
  if (!held) return undefined
  if (held.type !== undefined && held.type !== WORKING_FILE_TYPE) return undefined
  return held as ScopeFile
}

/**
 * Which version a `scope.json` is written in, or `undefined` when it is not one
 * this build can get a scope out of at all.
 *
 * Two different refusals, and they are not symmetrical. A version this build is
 * **older** than is refused rather than half-read, for the reason
 * `isWorkingFile` gives: it may carry meaning this build would silently drop on
 * its next save. A version this build is **newer** than is not a refusal at all
 * — it is a folder to migrate, which is what `migrate4to5.ts` is for. A folder
 * with no version is somebody's hand-made scope and is read as best we can, so
 * it answers with the version this build writes.
 */
export function folderFormatVersion(text: string): number | undefined {
  const parsed = parseJson(text)
  const held = headerOf(
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : undefined,
  )
  if (!held) return undefined
  const version = held.version
  if (version === undefined) return SCOPE_FORMAT_VERSION
  return typeof version === 'number' && version <= SCOPE_FORMAT_VERSION ? version : undefined
}

/**
 * Is this a header this build reads *as it stands*, rather than one it would
 * have to migrate first? {@link folderFormatVersion} is the wider question.
 */
function readableHeader(held: Record<string, unknown> | undefined): ScopeFile | undefined {
  const header = headerOf(held)
  if (!header) return undefined
  const version = header.version
  if (version !== undefined && !READABLE_SCOPE_VERSIONS.includes(version)) return undefined
  return header
}

function listOf(held: unknown): Record<string, unknown>[] {
  return Array.isArray(held)
    ? held.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
    : []
}

/**
 * The summary a screen needs, from `scope.json` alone.
 *
 * The point of a header file: listing a working directory reads one small
 * document per scope rather than a whole landscape. A scope with no diagrams IS
 * listed — that is a domain, and hiding it would hide everything filed under it
 * — which is the one thing this stopped doing at format 5.
 *
 * A folder this build would have to migrate is listed too: the name is in the
 * same field in every version of the header, and a scope you cannot see is a
 * scope you cannot ask to be migrated. `children` is empty; only whoever walks
 * the tree knows what is under it.
 */
export function scopeSummaryFrom(
  text: string, path: ScopePath, updatedAt?: string,
): ScopeSummary | undefined {
  const parsed = parseJson(text)
  const held = folderFormatVersion(text) === undefined ? undefined : headerOf(
    parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : undefined,
  )
  if (!held) return undefined
  return {
    path,
    name: typeof held.name === 'string' && held.name ? held.name : scopePathLabel(path),
    ...headerSays(held),
    ...(typeof held.description === 'string' ? { description: held.description } : {}),
    diagrams: Array.isArray(held.diagrams) ? held.diagrams.length : 0,
    children: [],
    ...(updatedAt ? { updatedAt } : {}),
  }
}

/**
 * The records and the rows, from `model.json`'s text alone — what the index
 * reads (ADR-0012 §2).
 *
 * One file per scope, deliberately: the index asks who owns an id and who else
 * draws it, and both are answered by `elements` and `relations`. A description
 * is a file of its own and is not read, so an element comes back here without
 * the prose {@link openScopeFolder} would have folded back into it — which is
 * exactly the difference between reading a tree to index it and reading a scope
 * to open it.
 *
 * No file is an empty pair: a folder with a `scope.json` and no `model.json` is
 * an ordinary domain. A file that is there and is not a model is `undefined`,
 * and never an empty pair — an empty pair is the claim "this scope defines
 * nothing", and a file that did not parse is not evidence for it. Whoever reads
 * the tree leaves such a scope out, which says *unknown*.
 */
export function modelListsFrom(
  text: string | undefined,
): { elements: DesignElement[]; relations: Relation[] } | undefined {
  if (modelUnreadable(text)) return undefined
  const held = text === undefined ? undefined : parseJson(text) as Record<string, unknown>
  return {
    elements: listOf(held?.elements)
      .filter((row) => typeof row.id === 'string')
      .map(({ explicit: _held, ...rest }) => elementRecord(rest)),
    relations: listOf(held?.relations)
      .filter((row) => typeof row.id === 'string') as unknown as Relation[],
  }
}

/**
 * One row of a model's elements or relations, by id, as {@link modelListsFrom}
 * reads it — with the file parsed once and no other row made: a thing's
 * history asks for one row of each of hundreds of versions of a large model.
 * `undefined` where the file is not a model or holds no such row.
 */
export function modelRowFrom(
  text: string | undefined, list: 'elements' | 'relations', id: string,
): DesignElement | Relation | undefined {
  const held = text === undefined ? undefined : parseJson(text)
  if (!held || typeof held !== 'object' || Array.isArray(held)) return undefined
  const row = listOf((held as Record<string, unknown>)[list]).find((one) => one.id === id)
  if (!row) return undefined
  if (list === 'relations') return row as unknown as Relation
  const { explicit: _held, ...rest } = row
  return elementRecord(rest)
}

/**
 * Is this a `model.json` that is there and is not a model — half a write, a
 * merge conflict's markers, a hand edit that lost a brace?
 *
 * The one question a reader of a scope has to ask before it reads one as
 * empty. Opened as empty, the next save writes an empty model over it and
 * removes every description filed beside it, because a description whose
 * element is not in the model is a file the format no longer writes. So a
 * scope that answers yes opens to be read and not to be written
 * (`ScopeSnapshot.unreadable`), the way a folder in a format this build does
 * not know does not open at all.
 */
export function modelUnreadable(text: string | undefined): boolean {
  if (text === undefined) return false
  const parsed = parseJson(text)
  return !parsed || typeof parsed !== 'object' || Array.isArray(parsed)
}

/**
 * Is this a `scope.json` that is there and says nothing this build can get a
 * scope out of — not JSON, not a header, or a version newer than this build?
 *
 * Such a folder does not open and is not listed, so its address looks free;
 * a save of a new scope there would write an empty header over one somebody
 * else's build wrote, or over a hand edit that lost a brace, and an empty
 * model over the model beside it. A store refuses that save, the way it
 * refuses one over a model that does not parse (ADR-0028, amended).
 */
export function headerUnreadable(text: string | undefined): boolean {
  return text !== undefined && folderFormatVersion(text) === undefined
}

/**
 * What the closed `platformCategory` of ADR-0013 reads as, now that a platform
 * carries an archetype and the sort of technology it is has become the
 * service it realises (ADR-0014).
 *
 * The last reader of the old field, and the only place its name survives. A
 * runtime was a place and a network still is; everything else — a broker, a
 * bus, a data platform, an identity provider, the tooling — was something
 * consumed, which is what `service` means. A record that already says what it
 * is keeps its own answer, and the old field is dropped here, so it is gone
 * from the file on the next save.
 */
const ARCHETYPE_OF_CATEGORY: Record<string, PlatformArchetype> = { runtime: 'place', network: 'network' }

function elementRecord(row: Record<string, unknown>): DesignElement {
  const { platformCategory, ...rest } = row
  const element = rest as unknown as DesignElement
  if (typeof platformCategory !== 'string' || element.kind !== 'platform' || element.platformArchetype !== undefined) {
    return element
  }
  return { ...element, platformArchetype: ARCHETYPE_OF_CATEGORY[platformCategory] ?? 'service' }
}

function readDiagram(folder: Folder, name: string): DesignDiagram | undefined {
  const definition = jsonAt(folder, `${DIAGRAMS_FOLDER}/${name}.json`)
  if (!definition || typeof definition.id !== 'string' || typeof definition.name !== 'string') {
    return undefined
  }
  if (definition.kind === 'drawing') return readDrawing(folder, name, definition)
  const laid = jsonAt(folder, `${DIAGRAMS_FOLDER}/${name}${GEOMETRY_SUFFIX}`)
  const { members, groups, lines, ...rest } = definition

  const geometry: Geometry = {
    nodes: listOf(laid?.nodes).filter((row) => typeof row.id === 'string') as unknown as NodeGeometry[],
  }
  // No geometry file at all: somebody deleted it, or a hand-made folder never
  // had one. Either way the geometry is not a decision anybody made yet — and
  // the view is still a complete list of what is on it.
  if (laid?.needsLayout === true || !laid) geometry.needsLayout = true
  if (laid?.canvas !== undefined) geometry.canvas = laid.canvas as Geometry['canvas']
  if (laid?.zones !== undefined) geometry.zones = laid.zones as Geometry['zones']
  // Present-versus-absent survives on both lists: an empty `routes` key in the
  // file is a diagram somebody emptied, and comes back as one.
  if (laid && 'groups' in laid) {
    geometry.groups = listOf(laid.groups)
      .filter((row) => typeof row.id === 'string') as unknown as DomainGroupRect[]
  }
  if (laid && 'routes' in laid) {
    geometry.routes = listOf(laid.routes)
      .filter((row) => typeof row.relationId === 'string') as unknown as RouteGeometry[]
  }
  // A sheet's hand-placed tiles and free items (ADR-0048): absent on every other view, and on a sheet nobody placed.
  if (laid && 'cells' in laid) geometry.cells = listOf(laid.cells).filter((row) => typeof row.id === 'string') as unknown as PosterCell[]
  if (laid && 'items' in laid) geometry.items = listOf(laid.items).filter((row) => typeof row.id === 'string') as unknown as PosterItemPlace[]

  return {
    ...(rest as unknown as Omit<DesignDiagram, 'members' | 'groups' | 'lines' | 'geometry'>),
    ...('groups' in definition
      ? { groups: listOf(groups).filter((row) => typeof row.id === 'string') as unknown as DiagramGroup[] }
      : {}),
    ...('lines' in definition
      ? { lines: listOf(lines).filter((row) => typeof row.relationId === 'string') as unknown as DiagramLine[] }
      : {}),
    members: listOf(members).filter((row) => typeof row.id === 'string') as unknown as DiagramMember[],
    geometry,
  }
}

/**
 * A drawing, from its definition and its XML. The picture and the links live
 * in the definition; the XML lives in the `.drawio`. Neither is a geometry.
 */
function readDrawing(folder: Folder, name: string, definition: Record<string, unknown>): DesignDiagram {
  const { members, groups: _groups, lines: _lines, picture, links, drawing: _nested, geometry: _geometry, ...rest } = definition
  const xml = textAt(folder, `${DIAGRAMS_FOLDER}/${name}${DRAWIO_SUFFIX}`)
  const address = typeof picture === 'string' ? picture : undefined
  const parsed = readDrawingLinks(links)
  const hasDrawing = xml !== undefined || address !== undefined || links !== undefined
  return {
    ...(rest as unknown as Omit<DesignDiagram, 'members' | 'geometry' | 'drawing'>),
    kind: 'drawing',
    members: listOf(members).filter((row) => typeof row.id === 'string') as unknown as DiagramMember[],
    ...(hasDrawing ? {
      drawing: {
        xml: xml ?? '',
        ...(address !== undefined ? { picture: address } : {}),
        links: parsed,
      },
    } : {}),
  }
}

function readDrawingLinks(held: unknown): DrawingLink[] {
  return listOf(held).flatMap((row) => {
    const area = row.area
    if (typeof row.shapeId !== 'string' || typeof row.elementId !== 'string') return []
    if (!area || typeof area !== 'object') return []
    const box = area as Record<string, unknown>
    if (typeof box.x !== 'number' || typeof box.y !== 'number' || typeof box.width !== 'number' || typeof box.height !== 'number') {
      return []
    }
    return [{
      shapeId: row.shapeId,
      elementId: row.elementId,
      area: { x: box.x, y: box.y, width: box.width, height: box.height },
    }]
  })
}

function readElements(folder: Folder): {
  elements: DesignElement[]
  explicitFields?: HostModel['explicitFields']
} {
  const held = jsonAt(folder, MODEL_FILE)
  const explicitFields: NonNullable<HostModel['explicitFields']> = {}
  const elements = listOf(held?.elements).flatMap((row) => {
    if (typeof row.id !== 'string') return []
    const { explicit, ...rest } = row
    if (explicit && typeof explicit === 'object') {
      explicitFields[row.id] = explicit as NonNullable<HostModel['explicitFields']>[string]
    }
    const prose = textAt(folder, `${DOCS_FOLDER}/${row.id}.md`)
    return [{
      ...elementRecord(rest),
      ...(prose !== undefined ? { description: markdownBody(prose) } : {}),
    }]
  })
  return {
    elements,
    ...(Object.keys(explicitFields).length ? { explicitFields } : {}),
  }
}

/** Every row that joins two elements, of whatever type it says it is. */
function readRelations(folder: Folder): Relation[] {
  return listOf(jsonAt(folder, MODEL_FILE)?.relations)
    .filter((row) => typeof row.id === 'string') as unknown as Relation[]
}

/**
 * Every decision file in the folder, in the order the pages want them: by list,
 * then by number. A file that is not a record is skipped rather than refused —
 * the folder belongs to the user and may have a `README.md` in it.
 */
export function readDecisions(files: readonly FolderFile[]): Adr[] {
  const prefix = `${DECISIONS_FOLDER}/`
  const found: Adr[] = []
  for (const file of files) {
    if (!file.path.startsWith(prefix) || !file.path.endsWith('.md')) continue
    if (!('text' in file)) continue
    const adr = adrFromFile(file.text, file.path)
    if (adr && ADR_STATUSES.includes(adr.status)) found.push(adr)
  }
  return found.sort((a, b) =>
    (a.subjectId ?? '').localeCompare(b.subjectId ?? '') || a.number - b.number)
}

/**
 * Every plan in the folder, in number order (ADR-0009).
 *
 * Flat, and skipping what is not one — a `README.md` in `transitions/` is
 * somebody's note about the plans, not a plan.
 */
export function readTransitions(files: readonly FolderFile[]): Transition[] {
  const prefix = `${TRANSITIONS_FOLDER}/`
  const found: Transition[] = []
  for (const file of files) {
    if (!file.path.startsWith(prefix) || !file.path.endsWith('.md')) continue
    if (!('text' in file)) continue
    const transition = transitionFromFile(file.text, file.path)
    if (transition) found.push(transition)
  }
  return found.sort((a, b) => a.number - b.number)
}

/**
 * Every observation in the folder, in number order, and every cause one
 * folder down (ADR-0021). A `README.md` in either is somebody's note.
 */
export function readObservations(files: readonly FolderFile[]): Observation[] {
  const prefix = `${OBSERVATIONS_FOLDER}/`
  const found: Observation[] = []
  for (const file of files) {
    if (!file.path.startsWith(prefix) || !file.path.endsWith('.md')) continue
    if (file.path.slice(prefix.length).includes('/')) continue
    if (!('text' in file)) continue
    const observation = observationFromFile(file.text, file.path)
    if (observation) found.push(observation)
  }
  return found.sort((a, b) => a.number - b.number)
}

/** The records in one folder under `observations/`, in number order. */
function readUnder<T extends { number: number }>(
  files: readonly FolderFile[], subfolder: string, read: (text: string, path: string) => T | undefined,
): T[] {
  const prefix = `${OBSERVATIONS_FOLDER}/${subfolder}/`
  const found: T[] = []
  for (const file of files) {
    if (!file.path.startsWith(prefix) || !file.path.endsWith('.md')) continue
    if (file.path.slice(prefix.length).includes('/')) continue
    if (!('text' in file)) continue
    const one = read(file.text, file.path)
    if (one) found.push(one)
  }
  return found.sort((a, b) => a.number - b.number)
}

export function readCauses(files: readonly FolderFile[]): Cause[] {
  return readUnder(files, CAUSES_SUBFOLDER, causeFromFile)
}

/** The solutions and the experiments, each one folder under the observations (ADR-0026). */
export function readSolutions(files: readonly FolderFile[]): Solution[] {
  return readUnder(files, SOLUTIONS_SUBFOLDER, solutionFromFile)
}

export function readExperiments(files: readonly FolderFile[]): Experiment[] {
  return readUnder(files, EXPERIMENTS_SUBFOLDER, experimentFromFile)
}

function readLogos(folder: Folder, held: ScopeFile): UploadedLogo[] {
  const named = new Set<string>()
  const library: UploadedLogo[] = []
  for (const entry of held.logos ?? []) {
    if (typeof entry?.key !== 'string') continue
    const label = typeof entry.label === 'string' ? entry.label : entry.key
    if (typeof entry.url === 'string') {
      library.push({ key: entry.key, label, url: entry.url })
      continue
    }
    if (typeof entry.file !== 'string') continue
    const path = `${LOGOS_FOLDER}/${entry.file}`
    const file = folder.get(path)
    if (!file) continue
    named.add(path)
    const mediaType = LOGO_MEDIA_TYPES[entry.file.split('.').pop() ?? ''] ?? 'application/octet-stream'
    library.push({ key: entry.key, label, url: markFor(file, mediaType) })
  }

  // A mark dropped into `logos/` by hand is simply there — the same rule the
  // folder store follows for a project dropped into the working directory.
  const extras = [...folder.keys()]
    .filter((path) => path.startsWith(`${LOGOS_FOLDER}/`) && !named.has(path))
    .sort()
  for (const path of extras) {
    const name = path.slice(LOGOS_FOLDER.length + 1)
    const extension = name.split('.').pop() ?? ''
    const mediaType = LOGO_MEDIA_TYPES[extension]
    if (!mediaType) continue
    const label = name.slice(0, -(extension.length + 1))
    library.push({ key: `lib:${slug(label)}`, label, url: markFor(folder.get(path)!, mediaType) })
  }
  return library
}

function markFor(file: FolderFile, mediaType: string): string {
  return 'bytes' in file
    ? dataUrl(mediaType, file.bytes)
    : dataUrl(mediaType, new TextEncoder().encode(file.text))
}

/**
 * The scope a folder holds, or `undefined` when it does not hold one.
 *
 * The path comes from where the folder IS and not from anything inside it: a
 * scope moved in the file manager is the scope at its new address, which is
 * what anybody moving it would expect.
 *
 * A folder with a `scope.json` and no views is a scope — a domain draws nothing
 * of its own and still holds its name, its decisions and its plans. Whether a
 * scope can be OPENED is the shell's question (`isOpenableScope`), not the
 * format's, and that is the line that moved at format 5.
 *
 * **What it leaves out is said on it** (`ScopeSnapshot.unread`), because
 * that is what a save needs to know before it removes anything (ADR-0028,
 * amended). `failed` are the files that were there and would not read, as
 * the store that tried says them.
 *
 * A file is **taken in** when the scope holds what it says: every record, every
 * picture and mark, a view's definition that parses and its geometry, a
 * description whose element the model names. One is **not**, and is on
 * `unread`, when it was there and would not read, or read and said nothing the
 * scope could hold: a view's definition
 * that does not parse, a geometry with no view read beside it, a description
 * of an element the model does not name, a `model.json` that is not a model.
 * A save writes what the snapshot holds, so a file it does not hold is one the
 * save would remove as *no longer wanted*, or write over — and neither is a
 * decision anybody made.
 *
 * Two cannot be left out, because the scope is not understood without them,
 * and they are on `unreadable` as well, which opens the scope to be read and
 * not written. `model.json`, because the scope written without it is an empty
 * model; and a mark `scope.json` names, because the header written without it
 * drops the mark's key and label for good. A `scope.json` that did not read is
 * no scope at all, and answers `undefined` here; the store says why.
 */
export function scopeFromFolder(
  files: readonly FolderFile[], path: ScopePath, failed: readonly string[] = [],
): ScopeSnapshot | undefined {
  const folder = folderOf(files)
  const held = readableHeader(jsonAt(folder, SCOPE_FILE))
  if (!held) return undefined

  const names = [...folder.keys()]
    .filter((path) => path.startsWith(`${DIAGRAMS_FOLDER}/`) && path.endsWith('.json')
      && !path.endsWith(GEOMETRY_SUFFIX))
    .map((path) => path.slice(DIAGRAMS_FOLDER.length + 1, -'.json'.length))
    .sort()

  // The header says the order; the folder says what is there. A diagram file
  // somebody added by hand comes last rather than not at all.
  // A drawing in a folder older than the format that keeps one is dropped:
  // the read succeeds, and the model has no drawing.
  const version = typeof held.version === 'number' ? held.version : SCOPE_FORMAT_VERSION
  const dropped = new Set<string>()
  const byName = new Map(names.map((name) => {
    const diagram = readDiagram(folder, name)
    if (diagram?.kind === 'drawing' && version < DRAWING_FORMAT) {
      dropped.add(name)
      return [name, undefined] as const
    }
    return [name, diagram] as const
  }))
  const ordered: DesignDiagram[] = []
  const seen = new Set<string>()
  for (const id of Array.isArray(held.diagrams) ? held.diagrams : []) {
    for (const [name, diagram] of byName) {
      if (diagram?.id !== id || seen.has(name)) continue
      seen.add(name)
      ordered.push(diagram)
      break
    }
  }
  for (const [name, diagram] of byName) {
    if (diagram && !seen.has(name)) ordered.push(diagram)
  }

  const decisions = readDecisions(files)
  const transitions = readTransitions(files)
  const observations = readObservations(files)
  const solutions = readSolutions(files)
  const causes = causesAsSaid(readCauses(files), solutions, held.version)
  const experiments = readExperiments(files)
  const { elements, explicitFields } = readElements(folder)
  const model: HostModel = {
    name: typeof held.name === 'string' && held.name ? held.name : scopePathLabel(path),
    ...(typeof held.description === 'string' ? { description: held.description } : {}),
    ...(held.defaults?.author !== undefined ? { defaultAuthor: held.defaults.author } : {}),
    ...(aspectScalesIn(held.aspectScales)),
    ...(held.defaults?.aspectConfig !== undefined
      ? { defaultAspectConfig: held.defaults.aspectConfig } : {}),
    ...(held.interchange?.formatVersion !== undefined
      ? { formatVersion: held.interchange.formatVersion } : {}),
    ...(held.interchange?.adrLinks !== undefined ? { adrLinks: held.interchange.adrLinks } : {}),
    ...(decisions.length ? { decisions } : {}),
    ...(transitions.length ? { transitions } : {}),
    ...(observations.length ? { observations } : {}),
    ...(causes.length ? { causes } : {}),
    ...(solutions.length ? { solutions } : {}),
    ...(experiments.length ? { experiments } : {}),
    ...operatingFrom((at) => textAt(folder, at)),
    ...assignmentsFrom((at) => textAt(folder, at)),
    ...checkMarksFrom((at) => textAt(folder, at)),
    ...commentsFrom([...folder.keys()], (at) => textAt(folder, at)),
    ...principlesFrom([...folder.keys()].map((at) => ({ path: at, text: textAt(folder, at) }))),
    ...principleGroupsFrom((at) => textAt(folder, at)),
    ...citationsFrom([...folder.keys()], (at) => textAt(folder, at)),
    ...evaluationsFrom([...folder.keys()], (at) => textAt(folder, at)),
    ...(explicitFields ? { explicitFields } : {}),
    elements,
    relations: readRelations(folder),
    diagrams: ordered,
  }

  return {
    path,
    model,
    ...headerSays(held),
    activeDiagramId: resolveActive(model, typeof held.activeDiagramId === 'string'
      ? held.activeDiagramId : undefined),
    logoLibrary: readLogos(folder, held),
    ...picturesIn(folder),
    ...carriedOf(held),
    // Read as far as it reads, so it can be looked at; said, so nothing writes
    // the empty model — or the header without a mark — it would be saved as.
    ...leftOut(folder, held, byName, elements, failed, dropped),
  }
}

/**
 * What the header says about the scope, each where it says it well: its
 * kind, its type from the operating model (ADR-0036, amended 17 October 2026)
 * — a unit type's id, never blank — its client, its links, and where it is
 * relevant as a topic (ADR-0042 §7).
 */
function headerSays(held: ScopeFile): Pick<ScopeSnapshot, 'kind' | 'unitTypeId' | 'client' | 'links' | 'relevantTo'> {
  return {
    ...(isScopeKind(held.kind) ? { kind: held.kind } : {}),
    ...(typeof held.unitTypeId === 'string' && held.unitTypeId ? { unitTypeId: held.unitTypeId } : {}),
    ...(typeof held.client === 'string' ? { client: held.client } : {}),
    ...(isLinkList(held.links) ? { links: held.links } : {}),
    ...(isTopicLinkList(held.relevantTo) && held.relevantTo.length ? { relevantTo: held.relevantTo } : {}),
  }
}

/** The keys of `scope.json` the header itself writes; any other is carried through a save. */
const HEADER_KEYS: ReadonlySet<string> = new Set<keyof ScopeFile>([
  'type', 'version', 'name', 'kind', 'unitTypeId', 'client', 'description', 'links', 'relevantTo', 'activeDiagramId', 'diagrams',
  'defaults', 'logos', 'interchange',
])

/**
 * What a header holds that this build does not write, for a save to hand
 * back (`ScopeSnapshot.carried`): a key a newer build added, or one a reader
 * that keeps more about a scope than a snapshot does wrote there. Dropping it
 * on the next save would be this build deciding what somebody else's key
 * was worth.
 */
function carriedOf(held: ScopeFile): Pick<ScopeSnapshot, 'carried'> {
  const carried = Object.fromEntries(Object.entries(held).filter(([key]) => !HEADER_KEYS.has(key)))
  return Object.keys(carried).length ? { carried } : {}
}

/** Whether a file of the kinds read whole is there and is not what it should be: a list, or an evaluation's object. */
function fileUnreadable(path: string, text: string | undefined): boolean {
  if (isThreadPath(path)) return commentFileUnreadable(text)
  if (isCitationsPath(path)) return citationFileUnreadable(text)
  return isEvaluationPath(path) ? evaluationFileUnreadable(text) : listFileUnreadable(text)
}

/** Whether one of those is there and is not a list. */
function listFileUnreadable(text: string | undefined): boolean {
  return operatingFileUnreadable(text) || assignmentFileUnreadable(text) || checkMarkFileUnreadable(text) || principleGroupsUnreadable(text)
}

/** What a reading left out, and what of that the scope cannot do without — see {@link scopeFromFolder}. */
function leftOut(
  folder: Folder,
  held: ScopeFile,
  views: ReadonlyMap<string, DesignDiagram | undefined>,
  elements: readonly DesignElement[],
  failed: readonly string[],
  dropped: ReadonlySet<string> = new Set(),
): Pick<ScopeSnapshot, 'unread' | 'unreadable'> {
  const modelFailed = failed.includes(MODEL_FILE) || modelUnreadable(textAt(folder, MODEL_FILE))
  // A list of the operating model, the assignments or the marks that is not
  // a list would be written back empty, as a `model.json` that is not a model
  // would (ADR-0036).
  // A thread's file likewise (ADR-0037): written back, it would lose the thread.
  // A record's citations likewise (ADR-0041 §7), and an evaluation (ADR-0043 §4).
  const threads = [...folder.keys()].filter((path) => isThreadPath(path) || isCitationsPath(path) || isEvaluationPath(path))
  const lists = [...LIST_FILES, ...threads].filter((path) => !failed.includes(path) && fileUnreadable(path, textAt(folder, path)))
  const unread = [...failed, ...untakenFiles(folder, views, elements, modelFailed, dropped), ...lists].sort()
  const unreadable = [
    ...(modelFailed ? [MODEL_FILE] : []),
    ...namedMarks(held).filter((mark) => failed.includes(mark)),
    ...LIST_FILES.filter((path) => failed.includes(path)),
    ...threads.filter((path) => failed.includes(path)),
    ...lists,
  ]
  return {
    ...(unread.length ? { unread } : {}),
    ...(unreadable.length ? { unreadable } : {}),
  }
}

/** The mark files `scope.json` names, by path in the folder. */
function namedMarks(held: ScopeFile): string[] {
  return (held.logos ?? [])
    .flatMap((entry) => (typeof entry?.file === 'string' ? [`${LOGOS_FOLDER}/${entry.file}`] : []))
}

/**
 * The files that read and that the scope does not hold — see
 * {@link readScopeFolder}. Every record reads as far as it reads (its number
 * is in its name), and every picture and mark is bytes, so what is left out is
 * a view that did not parse, a geometry with no view, a description of nobody,
 * and a `model.json` that is not one.
 */
function diagramStem(name: string): string {
  if (name.endsWith(GEOMETRY_SUFFIX)) return name.slice(0, -GEOMETRY_SUFFIX.length)
  if (name.endsWith(DRAWIO_SUFFIX)) return name.slice(0, -DRAWIO_SUFFIX.length)
  return name.slice(0, -'.json'.length)
}

function untakenFiles(
  folder: Folder,
  views: ReadonlyMap<string, DesignDiagram | undefined>,
  elements: readonly DesignElement[],
  modelFailed: boolean,
  dropped: ReadonlySet<string>,
): string[] {
  const ids = new Set(elements.map((element) => element.id))
  const untaken: string[] = []
  for (const path of folder.keys()) {
    const [within, name, deeper] = path.split('/')
    if (path === MODEL_FILE) {
      if (modelFailed) untaken.push(path)
    } else if (within === DIAGRAMS_FOLDER && deeper === undefined
      && (name.endsWith('.json') || name.endsWith(DRAWIO_SUFFIX))) {
      const stem = diagramStem(name)
      // A drawing an older scope is not allowed to keep was dropped on
      // purpose. It is not a file the read failed to understand.
      if (dropped.has(stem)) continue
      if (!views.get(stem)) untaken.push(path)
    } else if (within === DOCS_FOLDER && deeper === undefined && name.endsWith('.md')) {
      if (!ids.has(name.slice(0, -'.md'.length))) untaken.push(path)
    }
  }
  return untaken
}
