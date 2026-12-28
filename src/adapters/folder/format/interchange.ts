// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The working file as the interchange every source carries work out in and
 * takes it in from (ADR-0031 §2): the folder format, zipped, read out of and
 * written back into whatever repositories are handed in.
 *
 * The app reaches this only through `ports/Interchange.ts`, and loads it only
 * when a person exports, imports or opens a working file (`app/composition.ts`):
 * the codec, the readers of the older formats and the zip are nothing a first
 * screen needs. A process with no screen — a server over a database — reaches
 * it through `platform/node/workingFile.ts`, with repositories of its own.
 */
import { bareScope } from '../../../projects/scope'
import type { OpenRefusal, ScopeSnapshot } from '../../../projects/scope'
import {
  carriedOf, contentOf, drawingBytesOf, drawingPicturesOf, everyScope, nodeAt, picturesOf, placeTogether,
} from '../../../projects/scopeAccess'
import { isWithinScope, joinScopePath, ROOT_SCOPE } from '../../../projects/scopePath'
import type { ScopeAddress, ScopeId } from '../../../projects/scopeState'
import type {
  Arrival, BringInto, BringOptions, BroughtIn, CarriedOut, CarryFrom, CarryOptions, Interchange, Opened, ReadBack,
} from '../../../ports/Interchange'
import type { Repositories } from '../../../ports/Repositories'
import { withoutSignedNames } from '../../../model/adr'
import { recorderInCopy } from '../../../observations/recordedBy'
import { personIdsIn } from '../../../model/person'
import type { DistinctPair } from '../../../people/distinct'
import type { Person, PersonId } from '../../../people/person'
import { withoutNames } from '../../../people/shown'
import { openDocumentBytes, WORKING_FILE_MEDIA_TYPE, workingFileBytes, workingFileName } from './workingFile'
import {
  atThisFormat, compareManifests, manifestOf, manifestTotals, MANIFEST_TYPE,
} from './workingFileManifest'
import type { ManifestDifference, ManifestFile, WorkingFileManifest } from './workingFileManifest'
import { imageNameOfFile, namesInDocuments } from './imageLibrary'
import { imageNameKey, isImageName } from '../../../model/imageName'
import type { ImageName } from '../../../model/imageName'
import { WORKING_FILE_ACCEPTS } from './workingFileKinds'

/** What a working file is read out of: a source's scopes, its pictures' bytes, and its register where it keeps one. */
export type CarriedFrom = CarryFrom

/** What one is brought into: the same, and the history a landing may record in. */
export type BroughtInto = BringInto

export type { Arrival, BringOptions, BroughtIn, CarriedOut, CarryOptions, Opened } from '../../../ports/Interchange'

/**
 * The organisation, or the scope at `from` and every scope under it, as a
 * working file. Where the organisation holds nothing yet and nothing is
 * held, it is still an organisation with a name, and that is what is carried.
 */
export async function carryOut(
  from: CarriedFrom, options: CarryOptions = {},
): Promise<CarriedOut> {
  const at = options.from ?? ROOT_SCOPE
  const read = await everyScope(from, at)
  const held = await Promise.all((options.held ?? [])
    .filter((scope) => isWithinScope(scope.path, at))
    .map((scope) => pictured(from, scope, read.find((one) => one.path === scope.path))))
  const nameless = options.withoutNames ?? false
  // Without names means none: not even the names signatures kept (ADR-0036 §8), which the record holds and the copy does not.
  // Nor the name a recorder kept, and with names or without, a recorder's account stays where it means something (§10).
  const scopes = withHeld(read, held).map(saysWhatItLacks)
    .map((scope) => (nameless ? withNoSignedNames(scope) : scope))
    .map((scope) => withRecordersForACopy(scope, nameless, options.recorder))
  const carried = scopes.length ? scopes : [bareScope(ROOT_SCOPE, (await from.scopes.tree()).root.name)]
  const register = await peopleCarried(from, carried, at === ROOT_SCOPE, nameless)
  return carryScopes(carried, register.people, register.removed, register.distinct)
}

/** A scope whose decisions keep no name a signature kept: what a copy without names carries. */
function withNoSignedNames(scope: ScopeSnapshot): ScopeSnapshot {
  const decisions = scope.model.decisions
  return decisions?.length ? { ...scope, model: { ...scope.model, decisions: withoutSignedNames(decisions) } } : scope
}

/** A scope whose observations say who recorded them as a copy may: `recorderInCopy`, and what the history holds is not read here. */
function withRecordersForACopy(scope: ScopeSnapshot, nameless: boolean, source: CarryOptions['recorder']): ScopeSnapshot {
  const observations = scope.model.observations
  if (!observations?.some((one) => one.recordedBy !== undefined)) return scope
  return {
    ...scope,
    model: {
      ...scope.model,
      observations: observations.map((one) => {
        if (one.recordedBy === undefined) return one
        const { recordedBy, ...rest } = one
        const kept = recorderInCopy(recordedBy, { nameless, source })
        return kept ? { ...rest, recordedBy: kept } : rest
      }),
    },
  }
}

/**
 * The register a working file carries: all of it with the whole organisation,
 * and with part of it the entries those scopes name — and the entries those
 * were merged into, so every id resolves. Without names where asked. Every id
 * the register removed goes with either, the ids alone, so a removal is made
 * wherever the file lands; and every pair answered as not the same person
 * whose two entries go, ids and a day, with names or without.
 */
async function peopleCarried(
  from: CarriedFrom, scopes: readonly ScopeSnapshot[], whole: boolean, nameless: boolean,
): Promise<{ people: Person[]; removed: readonly PersonId[]; distinct: readonly DistinctPair[] }> {
  if (!from.people) return { people: [], removed: [], distinct: [] }
  const { people, removed, distinct = [] } = await from.people.list()
  let carried = [...people]
  if (!whole) {
    const named = new Set<string>()
    for (const scope of scopes) personIdsIn(scope.model, named)
    for (const person of people) if (named.has(person.id) && person.mergedInto) named.add(person.mergedInto)
    carried = people.filter((person) => named.has(person.id))
  }
  const going = new Set(carried.map((person) => person.id))
  return {
    people: nameless ? withoutNames(carried) : carried, removed,
    distinct: distinct.filter((pair) => going.has(pair.a) && going.has(pair.b)),
  }
}

/**
 * These scopes as a working file, the shallowest at its top and the rest
 * after it by address — one order, whatever order a source lists its tree
 * in, so two sources holding the same organisation write the same bytes.
 */
export async function carryScopes(
  scopes: readonly ScopeSnapshot[], people: readonly Person[] = [], removed: readonly PersonId[] = [], distinct: readonly DistinctPair[] = [],
): Promise<CarriedOut> {
  const ordered = [...scopes].sort((one, other) => byAddress(one.path, other.path))
  const manifest = await manifestOf(ordered)
  return {
    name: workingFileName(ordered[0]),
    bytes: workingFileBytes(ordered, manifest, people, removed, distinct),
    mediaType: WORKING_FILE_MEDIA_TYPE,
    without: ordered.flatMap((scope) => (scope.unread ?? []).map((file) => (scope.path ? `${scope.path}/${file}` : file))),
  }
}

/**
 * A scope the caller holds, with its pictures' bytes: a session holds its
 * library's entries and never the bytes, which are read here from where the
 * source keeps them, under the scope's identity — the held one's, or the one
 * read at its address.
 */
async function pictured(from: CarriedFrom, scope: ScopeSnapshot, read: ScopeSnapshot | undefined): Promise<ScopeSnapshot> {
  const id = scope.id ?? read?.id
  if (!id) return scope
  const carried = scope.imageLibrary === undefined && scope.images?.length ? await carriedOf(from.images, id, scope.images) : []
  const drawn = scope.drawingPictures === undefined ? await drawingPicturesOf(from.images, id, scope.model) : []
  return {
    ...scope,
    ...(carried.length ? { imageLibrary: carried } : {}),
    ...(drawn.length ? { drawingPictures: drawn } : {}),
  }
}

/**
 * A scope whose library names a picture whose bytes did not come with it,
 * saying so: the file is made without it, and the person is told, as for a
 * part of a scope that would not read.
 */
function saysWhatItLacks(scope: ScopeSnapshot): ScopeSnapshot {
  const carried = new Set((scope.imageLibrary ?? []).map((image) => image.file))
  const lacking = (scope.images ?? []).filter((entry) => !carried.has(entry.name)).map((entry) => `images/${entry.name}`)
  return lacking.length ? { ...scope, unread: [...(scope.unread ?? []), ...lacking] } : scope
}

/** Each scope held in place of the one read at its address; one read nowhere, added. */
function withHeld(read: readonly ScopeSnapshot[], held: readonly ScopeSnapshot[]): ScopeSnapshot[] {
  const byPath = new Map(held.map((scope) => [scope.path, scope]))
  const replaced = read.map((scope) => byPath.get(scope.path) ?? scope)
  const added = held.filter((scope) => !read.some((one) => one.path === scope.path))
  return [...added, ...replaced]
}

/** Addresses by UTF-16 code unit, which puts a scope before every scope under it. */
function byAddress(one: ScopeAddress, other: ScopeAddress): number {
  if (one === other) return 0
  return one < other ? -1 : 1
}

/**
 * A working file's scopes, the top placed at `at`; or why it did not open.
 *
 * A document an older build wrote names its pictures by where they were kept
 * (`../images/<file>`); the state names them `image:<name>` (ADR-0031 §3),
 * and so every scope is read here as the folder reads one — whatever source
 * it lands in, a picture is drawn from its name.
 */
export async function open(bytes: Uint8Array, at: ScopeAddress): Promise<Opened | { refused: OpenRefusal }> {
  const opened = openDocumentBytes(bytes, bareScope(at, ''))
  if (!opened.ok) return { refused: opened.messageKey }
  const was = [opened.scope, ...(opened.rest ?? [])]
  const named = was.map(withNames)
  const account = opened.manifest && named.some((scope, index) => scope !== was[index])
    ? await accountOfNamed(opened.manifest, was, named, opened.scope.path)
    : opened.manifest
  return {
    top: named[0],
    rest: named.slice(1),
    unopened: opened.unopened ?? [],
    ...(account ? { account } : {}),
    ...(opened.people ? { people: opened.people } : {}),
    ...(opened.removed ? { removed: opened.removed } : {}),
    ...(opened.distinct ? { distinct: opened.distinct } : {}),
  }
}

/**
 * A scope's pictures by their names, and its documents naming them so: a
 * file whose name the library would refuse is given one that passes, as the
 * folder gives it one. The scope itself where nothing names a picture by a
 * file.
 */
function withNames(scope: ScopeSnapshot): ScopeSnapshot {
  // Every name the library already takes is kept first, so a name made for
  // another file never takes one a document already says.
  const taken = new Set<string>()
  const names = new Map<string, ImageName>()
  const files = (scope.imageLibrary ?? []).map((image) => image.file)
  for (const file of files) {
    if (isImageName(file) && !taken.has(imageNameKey(file))) {
      taken.add(imageNameKey(file))
      names.set(file, file)
    }
  }
  for (const file of files) if (!names.has(file)) names.set(file, imageNameOfFile(file, taken))
  const model = namesInDocuments(scope.model, (file) => names.get(file))
  const renamed = [...names].some(([file, name]) => file !== name)
  if (!renamed && !rewroteAny(scope.model, model)) return scope
  return {
    ...scope,
    model,
    ...(scope.imageLibrary ? { imageLibrary: scope.imageLibrary.map((image) => ({ ...image, file: names.get(image.file) ?? image.file })) } : {}),
  }
}

/** Whether a rewrite of the documents changed one: it keeps every record it did not change as it was. */
function rewroteAny(was: ScopeSnapshot['model'], now: ScopeSnapshot['model']): boolean {
  const lists = ['decisions', 'transitions', 'observations', 'causes', 'solutions', 'experiments'] as const
  return now.elements.some((element, at) => element !== was.elements[at])
    || lists.some((key) => (now[key] ?? []).some((record, at) => record !== was[key]?.[at]))
}

/**
 * The file's manifest, held to the scopes as they are read: each part the
 * reading rewrote is what the rewrite made of it — but only where the part
 * the file holds is the one its manifest lists, so a part that arrived
 * damaged in the file still reads as damaged.
 */
async function accountOfNamed(
  account: WorkingFileManifest, was: readonly ScopeSnapshot[], named: readonly ScopeSnapshot[], top: ScopeAddress,
): Promise<WorkingFileManifest> {
  const [before, after] = await Promise.all([manifestOf(was, top), manifestOf(named, top)])
  const same = (one: ManifestFile | undefined, other: ManifestFile) => one?.sha256 === other.sha256 && one.bytes === other.bytes
  return {
    ...account,
    scopes: account.scopes.map((scope) => {
      const read = before.scopes.find((one) => one.path === scope.path)
      const made = after.scopes.find((one) => one.path === scope.path)
      if (!read || !made) return scope
      const intact = scope.files.every((file) => same(read.files.find((one) => one.path === file.path), file))
      return intact ? { ...scope, files: made.files } : scope
    }),
  }
}

/**
 * What was opened, landed as `scope.replace` steps, every scope or none,
 * each picture's bytes put before the step that names it (`placeTogether`).
 * With `before`, every scope about to be replaced that is there is recorded
 * first; with `subject`, the replacing of every scope becomes an entry.
 */
export async function bringIn(
  into: BroughtInto, opened: Opened, options: BringOptions = {},
): Promise<BroughtIn> {
  const held = [opened.top, ...opened.rest]
  const addresses = held.map((scope) => scope.path)
  if (options.before) {
    const there = await idsAt(into, addresses)
    if (there.length) await into.history.record({ scopes: there, subject: options.before })
  }
  const setAside = await placeTogether(into, held.map((scope) => ({
    address: scope.path, content: contentOf(scope, []), pictures: picturesOf(scope.imageLibrary),
    drawings: drawingBytesOf(scope.drawingPictures),
    ...(options.putBack && scope === opened.top ? { putBack: options.putBack } : {}),
  })))
  if (options.subject) await into.history.record({ scopes: await idsAt(into, addresses), subject: options.subject })
  // The register after the scopes: a landing refused lands none of it.
  if (into.people && (opened.people?.length || opened.removed?.length)) {
    await into.people.bringIn(opened.people ?? [], opened.removed ?? [], opened.distinct ?? [])
  }
  return { setAside }
}

/** The identities of the scopes at these addresses, where there are any. */
async function idsAt(into: Pick<Repositories, 'scopes'>, addresses: readonly ScopeAddress[]): Promise<ScopeId[]> {
  const tree = await into.scopes.tree()
  return addresses.flatMap((address) => {
    const node = nodeAt(tree, address)
    return node ? [node.id] : []
  })
}

/**
 * What landed, read back through `read` and held to the file (ADR-0023,
 * amended): to its manifest where it carries one; otherwise to a manifest made
 * from the scopes it opened to, with any scope in it that would not open
 * counted as missing. A read that fails is a scope that is not there.
 */
export async function check(opened: Opened, read: ReadBack): Promise<Arrival> {
  const top = opened.top.path
  const carried = accountOf(opened)
  const expected = carried ?? await ownManifest(opened)
  const landed = (await Promise.all(expected.scopes.map(async (want) => {
    const at = joinScopePath(top, want.path)
    const held = await read(at).catch(() => undefined)
    return held ? [{ ...held, path: at }] : []
  }))).flat()
  const difference = compareManifests(await atThisFormat(expected, landed, top), await manifestOf(landed, top))
  return arrivalOf(expected, carried !== undefined, difference)
}

/** The manifest an opening carried: what {@link open} put there, read when the file was. */
function accountOf(opened: Opened): WorkingFileManifest | undefined {
  const said = opened.account as Partial<WorkingFileManifest> | undefined
  return said?.type === MANIFEST_TYPE ? said as WorkingFileManifest : undefined
}

/** The manifest a file with none of its own is held to: what it opened to, and what it would not. */
async function ownManifest(opened: Opened): Promise<WorkingFileManifest> {
  const made = await manifestOf([opened.top, ...opened.rest], opened.top.path)
  const unopened = opened.unopened.map((path) => ({
    path, name: path, files: [], views: [],
    counts: {
      elements: 0, relations: 0, views: 0, decisions: 0, plans: 0, observations: 0,
      causes: 0, solutions: 0, experiments: 0, pictures: 0, marks: 0,
    },
  }))
  return { type: MANIFEST_TYPE, version: 1, scopes: [...made.scopes, ...unopened] }
}

/** A comparison, in the seam's words. */
function arrivalOf(expected: WorkingFileManifest, accounted: boolean, difference: ManifestDifference | undefined): Arrival {
  const totals = manifestTotals(expected)
  return {
    accounted,
    scopes: expected.scopes.map((scope) => ({ address: scope.path, name: scope.name })),
    totals: { scopes: totals.scopes, views: totals.views, parts: totals.files },
    ...(difference ? {
      short: {
        scopes: difference.scopes.map((scope) => ({
          address: scope.path,
          name: scope.name,
          absent: scope.absent,
          views: scope.views.map((view) => ({ id: view.id, name: view.name })),
          missing: scope.missingFiles.length,
          changed: scope.changedFiles.length,
        })),
        omitted: difference.omitted.map((left) => ({ address: left.path, parts: left.files.length })),
      },
    } : {}),
  }
}

/** The working file, as the seam the app and a server ask for it by. */
export const WORKING_FILE_INTERCHANGE: Interchange = {
  accepts: WORKING_FILE_ACCEPTS,
  carryOut,
  open,
  bringIn,
  check,
}
