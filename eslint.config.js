import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import { relative } from 'node:path'

/**
 * Every line of TypeScript in the repository. The editor's tree under
 * `vendor/` used to have its own config; there is one now.
 *
 * The rules that matter are at the bottom: they guard the layering. An
 * architecture that lives only in a readme disappears in the third hurried
 * patch — not out of ill will, but because one `import` is always the shortest
 * path in the moment. These rules close that path, immediately, with a sentence
 * explaining why. That is cheaper than a review round and far cheaper than
 * pulling it apart again later.
 *
 * The layers, inside out:
 *
 *   model/ layout/ platform/   arithmetic. No React, no browser, no storage.
 *   ports/                     the seams: interfaces, no implementations.
 *   adapters/                  the outside world, one per flavour.
 *   providers/                 a place work is kept, whole: the adapters it
 *                              is built on, its way in and the chrome it draws.
 *   ui/ in each module,
 *   editor/, app/              React.
 *   app/composition.ts         who gets which adapter — the only place that
 *                              knows both.
 *
 * References point inward. The pure modules know nobody, `adapters` and the
 * React side talk to `ports`, and only `app/composition.ts` chooses. The full
 * module-by-module matrix lands with the module indices; these are the rules
 * that were already here, pointing at where their code lives now.
 */

/**
 * THE IMPORT MATRIX — who may know about whom.
 *
 * A row per module, listing what it may import besides itself. Everything not
 * listed is an error with a sentence saying why, so the shape of the app is
 * readable here rather than reconstructable from three hundred import lines.
 *
 * Three modules are leaves everyone may read and so have short rows of their
 * own: `i18n` (the words), `platform` (a refusal, a diagnostic, the window) and
 * `widgets` (icons and one dialog, with no knowledge of the model). Nobody
 * imports `app`: it is the composition root, and a module that needs something
 * from it takes it as a prop.
 *
 * Between the features and `app` is a tier where a feature is composed of
 * features (ADR-0049): `session`, the seam a window fills, and over it `units`,
 * `guidance` and `organisation`, in that order. Each may import the features
 * its row names, the seam, and the composed modules before it in the list —
 * never one after it, so no loop is possible — and only `app` and a composed
 * module later in the list may import one of them. None may import `app`.
 * They are refused by a rule of their own (`COMPOSED`, below), because their
 * names are also files' names elsewhere.
 *
 * Over all of it is the surface a build composed from this one imports
 * (ADR-0022, amended): `composed/`, four folders of small entries, one per
 * kind of process that loads them. An entry re-exports names from the files
 * that hold them and holds no code. `composed/process` computes and may be
 * loaded anywhere; `composed/node` may say what `platform/node` says;
 * `composed/renderer` may read what `app` reads, and `app`; and
 * `composed/testing` is test support under another name. No row lists any of
 * them, so nothing in this tree imports its own surface.
 *
 * Generated rather than written out, because a hand-written matrix is where the
 * eleventh row quietly disagrees with the other ten — and because a per-module
 * `no-restricted-imports` block REPLACES the rule rather than adding to it, so
 * every row has to be complete.
 *
 * One row is a folder inside another module: `platform/node`, the only place in
 * `src/` that may say `node:`. It is a row rather than a rule of its own because
 * everything the matrix does for a module it has to do for this one too — most
 * of all keeping it OUT of every other row, since a renderer bundle that pulls
 * in `node:child_process` fails at the first import. It comes after `platform`
 * in this list on purpose: its files match both rows, and the last config wins,
 * so `platform`'s shorter row must not be the one left standing.
 */
const MODULES = [
  'model', 'layout', 'flow', 'i18n', 'platform', 'platform/node', 'widgets', 'people', 'documentation', 'comments', 'principles', 'blocks', 'decisions', 'observations',
  'operating', 'roadmap', 'business', 'technology', 'schematic', 'search', 'projects', 'editor', 'agent', 'ports', 'adapters', 'providers',
  'help', 'session', 'units', 'guidance', 'organisation', 'app',
  'composed/process', 'composed/node', 'composed/renderer', 'composed/testing',
]

/** The surface's four folders: in the list so every row refuses them, and left out of `app`'s. */
const isSurface = (module) => module.startsWith('composed/')

const MAY_IMPORT = {
  model: ['i18n', 'platform'],
  layout: ['model', 'i18n', 'platform'],
  // The canvas (ADR-0053): React and rectangles. It imports nothing of this tree, so it can be lifted out of it whole.
  flow: [],
  i18n: [],
  platform: ['i18n'],
  'platform/node': ['model', 'i18n', 'platform', 'projects'],
  widgets: ['i18n'],
  people: ['model', 'i18n', 'platform', 'widgets'],
  documentation: ['model', 'i18n', 'platform', 'widgets'],
  // A thread is read and written in every reader that takes one (ADR-0037):
  // its body is a description's Markdown, and its author is a person picked
  // from the register.
  comments: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'people'],
  // A page with a field that names a person asks the register what a reference
  // reads as, and offers its picker (ADR-0036 §8): the people module, beside it.
  // A principle is cited from the records that follow it (ADR-0041): its
  // section is drawn on every citable reader, so it sits under them.
  principles: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'people', 'comments'],
  // A building block is an element with requirements, and each scope's evaluation of it (ADR-0043):
  // its page draws a document, and its grids are read where a document refers to one.
  blocks: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'people', 'comments', 'principles'],
  decisions: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'people', 'comments', 'principles'],
  observations: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'people', 'comments', 'principles'],
  operating: ['model', 'i18n', 'platform', 'widgets', 'documentation'],
  roadmap: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'decisions', 'people', 'comments', 'principles'],
  business: ['model', 'i18n', 'platform', 'widgets', 'documentation'],
  technology: ['model', 'flow', 'i18n', 'platform', 'widgets'],
  // A view read as its bands and main flows (ADR-0053): derived from the model and drawn on the canvas.
  schematic: ['model', 'i18n', 'platform', 'widgets', 'flow'],
  search: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'decisions', 'observations', 'roadmap'],
  projects: ['model', 'i18n', 'platform', 'decisions', 'observations', 'ports', 'people'],
  editor: ['model', 'layout', 'flow', 'i18n', 'platform', 'widgets', 'documentation', 'search', 'people', 'comments', 'principles', 'blocks', 'schematic'],
  agent: ['model', 'layout', 'i18n', 'platform', 'documentation', 'decisions', 'observations', 'business', 'search', 'people', 'comments', 'principles'],
  ports: ['model', 'platform', 'projects', 'agent', 'people'],
  adapters: ['model', 'platform', 'projects', 'ports', 'agent', 'observations', 'people'],
  providers: ['model', 'i18n', 'platform', 'widgets', 'projects', 'ports', 'adapters', 'people'],
  // The help is a page of its own (`help/index.html`), loaded beside the app and
  // never inside it: it draws with the kit and the words, and knows no screen.
  help: ['i18n', 'platform', 'widgets'],
  // The composed tier (ADR-0049), in the order of the list above: the seam
  // first, then each module over the ones before it.
  session: ['model', 'i18n', 'platform', 'widgets', 'ports', 'projects', 'agent'],
  units: ['model', 'i18n', 'platform', 'widgets', 'people', 'operating', 'business', 'editor', 'projects', 'agent', 'session'],
  guidance: ['model', 'i18n', 'platform', 'widgets', 'documentation', 'decisions', 'observations', 'principles', 'blocks', 'projects', 'session'],
  organisation: [
    'model', 'i18n', 'platform', 'widgets', 'people', 'documentation', 'comments', 'principles', 'blocks', 'decisions', 'observations',
    'roadmap', 'business', 'search', 'editor', 'projects', 'agent', 'ports', 'session', 'units', 'guidance',
  ],
  // `platform/node` is the one thing the top of the tree may not have either:
  // `app` is the renderer, and code that says `node:` cannot be in it.
  app: MODULES.filter((m) => m !== 'adapters' && m !== 'providers' && m !== 'app' && m !== 'platform/node' && !isSurface(m)),
  // The surface (ADR-0022, amended). A process entry reads the modules that
  // compute — and the pure files of three that also draw, whose `ui/` and
  // whose barrel the rule for a module that computes refuses it — and two
  // files and one folder besides (`NARROW_EDGES`); a node
  // entry reads what `platform/node` reads, and `platform/node`; a renderer
  // entry reads what the shell reads, and the shell. The testing entries are
  // exempt, as `app/testing/` is (`EXEMPT`), so their row is never asked.
  'composed/process': ['model', 'i18n', 'platform', 'projects', 'ports', 'agent', 'people', 'observations', 'business', 'roadmap'],
  'composed/node': ['model', 'i18n', 'platform', 'projects', 'platform/node'],
  'composed/renderer': [
    ...MODULES.filter((m) => m !== 'adapters' && m !== 'providers' && m !== 'platform/node' && !isSurface(m)),
  ],
  'composed/testing': [],
}

const WHY = {
  model: 'The model is the bottom of the tree: the words and the platform are all it may know.',
  layout: 'Layout computes geometry over the model. It draws nothing and stores nothing.',
  flow: 'The canvas knows cards, lines and a window over them: no model, no words and no kit. What a card means and what a line says reach it as props.',
  i18n: 'The words know nobody — every module hands its own slice to the registry.',
  platform: 'A refusal, a diagnostic, the window. Everything may read it, so it may read almost nothing.',
  'platform/node': 'Node and nothing else: `node:` lives here, so this folder may read the pure modules — and, of the implementations, only the folder\'s own format (`adapters/folder/format/`, ADR-0031 §4) — and is imported by no module at all: only by a process that has a node under it (electron/main, or a build composed from this one).',
  widgets: 'An icon does not know what an element is. Anything model-shaped belongs in the module that draws it.',
  people: 'The register of people is kept outside the history (ADR-0036): its rules, what a reference reads as, and its page. It reads the model\'s shape of a reference and nothing a scope holds, and every module that shows a person asks it for the name.',
  documentation: 'documentation renders a description: the model, the words and the widgets.',
  comments: 'A thread of comments on a record (ADR-0037): the pure rules of a thread and of what travels with a record, and the one thread every reader mounts. It reads the model, renders a body as a description is rendered, and names its author from the register.',
  principles: 'A principle is a record of any scope that guides designs and decisions (ADR-0041): its rules, its citations and the section every citable reader mounts. It does not know how the model is drawn or where it is saved.',
  blocks: 'A building block says what every solution reuses and each scope\'s evaluation of it says what fits there (ADR-0043): its page, its register and the grids. It does not know how the model is drawn or where it is saved.',
  decisions: 'A decision is markdown about the model. It does not know how the model is drawn or where it is saved.',
  observations: 'An observation is what was seen and a cause what lies behind it (ADR-0021): markdown over the model, laid out in lanes. It does not know how the model is drawn or where it is saved.',
  operating: 'The operating model is records at the organisation (ADR-0036): the libraries it starts from, bringing them in, and the page that edits it. It does not know how the model is drawn or where it is saved.',
  roadmap: 'A roadmap is the model on a time axis, and the plans over it. It does not know how a landscape is drawn or where it is saved.',
  business: 'A sheet is laid out from the model\'s own trees, not dragged. It does not know what a canvas is, nor a project.',
  technology: 'A platform\'s report is derived from the rows that name it (ADR-0013). It is read, never drawn and never captured, so it does not know what a canvas is, nor a project.',
  schematic: 'A schematic is a view read as its bands, its blocks and the main flows between them (ADR-0053): derived from the model, laid out by arithmetic and drawn on the canvas. It stores nothing and knows no editor.',
  search: 'search reads what it searches — the model, documentation, decisions, observations, plans — and nothing that draws them.',
  projects: 'A project is what is saved and reopened: the model, its decisions, and the ports it is saved through.',
  editor: 'The editor takes a model and emits batches. Decisions and projects reach it as props.',
  agent: 'An agent asks about the landscape in the landscape\'s own terms — including a laid-out page, which is arithmetic like any other. It does not know how the model is drawn or where it is saved.',
  ports: 'A seam names what crosses it: a project, a model, a diagnostic, an agent\'s request.',
  adapters: 'An adapter fills one seam: the model, projects, ports, platform and the agent\'s vocabulary are all it may know — and, of the analysis, what older data meant (`observations/rootsFromSolutions`, ADR-0032 §9), which every place work is kept reads the same way.',
  providers: 'A provider is a place work is kept, whole: its implementation, its way in and its chrome (ADR-0022, ADR-0031 §4). It may draw, in the language that is on, and name how it keeps work; only the composition root registers one, and it knows no screen of the app\'s.',
  help: 'The help is its own page beside the app: the kit, the words and the platform\'s facts are all it may know, so it opens with nothing open and adds nothing to the app\'s first download.',
  session: 'What a window lends the pages drawn in it: a write in another scope under its rights, a refusal held, a finding marked, the folds kept while it is open, where a press may go. It draws no page and chooses nothing; the shell fills it (ADR-0049).',
  units: 'The organisation as units, drawn: the chart, the Conway map, a unit made, moved and deleted. Composed of the modules it names and of what the window lends; it knows no frame, no workspace and no boot (ADR-0049).',
  guidance: 'Principles, building blocks and references read over the tree: what a page of any of them is handed, and how a reference is drawn. Composed of the modules it names and of what the window lends (ADR-0049).',
  organisation: 'A scope\'s home and what is read over the whole tree from it: the register, the checks, the topics, who serves it, its settings. It knows no frame and no boot (ADR-0049).',
  app: 'Ask for a ProjectStore / PreferencesStore / DocumentGateway; src/app/composition.ts picks which.',
  'composed/process': 'A process entry is loaded by a process with no screen: it re-exports from the modules that compute, the folder\'s own format and the two files of the kit that are data (`tokens`, `accent`), and from nothing that draws (ADR-0022, amended).',
  'composed/node': 'A node entry re-exports what only a process with a node under it may load: `platform/node` and what that folder may read (ADR-0022, amended).',
  'composed/renderer': 'A renderer entry re-exports what the shell may read, and the shell: never an implementation, a provider or anything that says `node:` (ADR-0022, amended).',
  'composed/testing': 'A testing entry re-exports test support: the contracts, the fixtures and the harness (ADR-0022, amended).',
}

/**
 * Which modules compute and nothing else. React, MUI, Emotion or the canvas in
 * one of these means a node test has to boot a DOM to ask where a box goes —
 * which is how thirteen pure files ended up importing a canvas library for four
 * strings.
 *
 * Part of the same generated rule as the matrix rather than a block of its own,
 * because a second block naming the same files would REPLACE
 * `no-restricted-imports` instead of adding to it, and the matrix would silently
 * stop applying to exactly the modules that most need it.
 */
const PURE = ['model', 'layout', 'platform', 'platform/node', 'ports', 'projects', 'i18n', 'agent', 'composed/process', 'composed/node']
const SCREEN_PACKAGES = ['react', 'react-dom', 'react/*', '@mui/*', '@emotion/*']

/**
 * The barrels that carry a page, and so are not a way in for a module that
 * computes.
 *
 * Keeping a pure module out of every `ui/` folder is not the same promise as
 * keeping a screen out of it, and the difference is a barrel: an `index.ts` at a
 * module's root, pure by its own extension, that re-exports its module's pages
 * so a screen can have them in one import. `agent/commandFor.ts` said
 * `from '../business'` for six pure functions and got React, MUI and three
 * dialogs with them — into the module the desktop's agent server loads in a
 * process that has no DOM at all.
 *
 * So a pure module names the file the function is in, which is what the module
 * map asks of every cross-module import anyway. Listed by hand because a lint
 * config cannot walk an import graph; `src/agent/pure.test.ts` walks the one
 * chain where it matters, and is what would catch a barrel that grows a page
 * after this line was written.
 *
 * `paths` rather than `patterns`, because this is the one restriction here that
 * has to be exact. A `group` is matched with gitignore semantics, where a
 * pattern ending in a folder's name covers everything *under* that folder too —
 * so a group naming the `i18n` barrel would forbid `i18n/strings` with it, which
 * is the file these imports are being sent to. A negated glob does not narrow a
 * group in this ESLint either (see the table's exemption above), so the four
 * spellings a barrel has from inside `src/` are written out instead.
 */
const BARRELS_THAT_DRAW = [
  'i18n', 'widgets', 'people', 'comments', 'principles', 'blocks', 'decisions', 'observations', 'operating', 'roadmap', 'business', 'technology', 'schematic', 'search',
]

/** A barrel as it is written from inside `src/`: one level up, or two from `platform/node`. */
const barrelPaths = (from) => BARRELS_THAT_DRAW
  .filter((to) => to !== from)
  .flatMap((to) => [`../${to}`, `../../${to}`, `../${to}/index`, `../../${to}/index`])
  .map((name) => ({
    name,
    message: 'This module computes, and that barrel has pages on it: name the file the function is in.',
  }))


/**
 * The one hole in the matrix, and it is a hole on purpose.
 *
 * These two files ARE the composition: they import every module's `strings/`
 * slice and spread them into the table `t()` reads. It has to be a static
 * import, because `StringKey` is `keyof typeof EN` and a type cannot be built
 * from a runtime registration.
 *
 * Exempting the composing files rather than widening the row to every module's
 * strings folder, because a negated glob inside a `no-restricted-imports` group
 * does not narrow one in this ESLint — it is silently ignored, which would have
 * left the whole i18n row unenforced. Every other file in `i18n` knows nobody.
 */
const COMPOSES_THE_TABLE = [
  'src/i18n/strings.en.ts',
  'src/i18n/strings.nl.ts',
  'src/i18n/strings.de.ts',
]

/**
 * Files their own module's row does not apply to. `i18n` has both exceptions:
 * the files that compose the tables, and `LanguageContext` — a language needs
 * a context to travel in, and it is the one screen-shaped file down here.
 */
const EXEMPT = {
  i18n: ['src/i18n/LanguageContext.tsx', ...COMPOSES_THE_TABLE],
  // Test support that a build composed from this one imports: exempt as
  // `app/testing/` is, and for the same reason.
  'composed/testing': ['src/composed/testing/**'],
}

/**
 * THE LICENCE, ON EVERY FILE.
 *
 * `LICENSE` says what the tree is under; a file that has left the tree — a
 * fork, a gist, an answer, a bug report — says nothing unless it carries the
 * line itself, and a licence scanner reads the file rather than the repository.
 * `scripts/spdx.mjs` wrote them once and can write the next one (`--check`
 * lists what is missing); this is what keeps a new file from arriving without.
 *
 * A local rule rather than a plugin: it is fifteen lines, and a dependency in
 * the lint config is a dependency in every contributor's install.
 */
const SPDX = [
  '// SPDX-License-Identifier: AGPL-3.0-only',
  '// SPDX-FileCopyrightText: 2024\u20132026 Lionsville Group BV',
]

const licenceHeader = {
  rules: {
    header: {
      meta: {
        type: 'problem',
        fixable: 'code',
        schema: [],
        messages: { missing: 'Every source file carries its licence. Run `node scripts/spdx.mjs`.' },
      },
      create(context) {
        return {
          Program(node) {
            const source = context.sourceCode ?? context.getSourceCode()
            const lines = source.getText().split('\n')
            // A shebang is the one line that has to come first; the header
            // goes under it.
            const at = lines[0]?.startsWith('#!') ? 1 : 0
            if (lines[at] === SPDX[0] && lines[at + 1] === SPDX[1]) return
            const offset = lines.slice(0, at).reduce((n, line) => n + line.length + 1, 0)
            context.report({
              node,
              loc: { line: at + 1, column: 0 },
              messageId: 'missing',
              fix: (fixer) => fixer.insertTextAfterRange([0, offset], `${SPDX.join('\n')}\n\n`),
            })
          },
        }
      },
    },
  },
}

/**
 * THE MATRIX IS AN ALLOW-LIST, AND THIS IS WHAT MAKES IT ONE.
 *
 * The rows below say what each module may import, and a module nobody listed
 * has no row — which used to mean no rule at all: a new folder under `src/`
 * could import anything, and anything could import it, because every `group`
 * is built from `MODULES` and a folder outside it is in no group. The matrix
 * was documented as an allow-list and behaved as a deny-list for the one case
 * an allow-list exists for.
 *
 * So a file under `src/` whose folder is not a module fails here, with the
 * sentence that says what to do about it. The answer is always the same: add
 * the folder to `MODULES` with a row of its own and a `WHY`, or put the file in
 * the module it belongs to. The declarations at the root of `src/` are the one
 * thing that is not in a module, and they hold no code.
 */
const TOP_LEVEL = new Set(MODULES.map((module) => module.split('/')[0]))

const knownModule = {
  rules: {
    'known-module': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          stray: '`src/{{folder}}` is not a module, so the import matrix says nothing about it. Add it to MODULES in eslint.config.js with a row and a reason, or move the file into the module it belongs to.',
          loose: 'A file at the root of `src/` is in no module, so the import matrix says nothing about it. Only declarations (`*.d.ts`) live there.',
        },
      },
      create(context) {
        return {
          Program(node) {
            // From the root of the repository rather than by looking for a
            // folder called `src` in the path, which a checkout may well sit in.
            const [top, ...inside] = relative(context.cwd, context.filename).split(/[\\/]/)
            if (top !== 'src') return
            if (inside.length === 1) {
              if (!inside[0].endsWith('.d.ts')) context.report({ node, messageId: 'loose' })
              return
            }
            if (!TOP_LEVEL.has(inside[0])) context.report({ node, messageId: 'stray', data: { folder: inside[0] } })
          },
        }
      },
    },
  },
}

/**
 * AN EDGE NARROWER THAN A MODULE.
 *
 * The matrix grants whole modules, and once in this tree that is too much:
 * `platform/node` reads the folder's own format — the settings file a folder
 * keeps, which the desktop's main process writes and keeps out of the folder's
 * history — and the folder's format is an implementation's, in
 * `adapters/folder/format/` (ADR-0031 §4: nothing outside `adapters/`,
 * `platform/node/`, `electron/` and the composition root imports the folder
 * format). Granting it `adapters` would let the node side reach every store and
 * seam there is; so it is granted that one folder, and the rest of `adapters`
 * stays refused. Nothing under `adapters/folder/format/` may import
 * `platform/node` in return — the adapters row already says so — and
 * `build/layering.test.ts` holds both.
 *
 * The surface's process entries have the same edge for the same reason — a
 * process with no screen that keeps a folder runs the folder's format as a
 * library — and one narrower still: of `widgets`, the two files of the kit
 * that are data and arithmetic, the token table and the accent rule, which a
 * server's own pages wear. `only` names files where `within` names a folder.
 */
const NARROW_EDGES = {
  'platform/node': [{ to: 'adapters', within: 'folder/format' }],
  'composed/process': [
    { to: 'adapters', within: 'folder/format' },
    { to: 'widgets', within: 'kit', only: ['tokens', 'accent'] },
  ],
}

/**
 * THE COMPOSED TIER IS REFUSED BY WHERE A SPECIFIER GOES, NOT BY A NAME IN IT.
 *
 * Every other module is refused with a `group`, which is matched the way a
 * gitignore line is: a pattern ending in a module's name covers any specifier
 * with that name as a segment. That has been exact for as long as no file was
 * called what a module is called. The composed modules are called what the
 * domain calls things, and files already are too: `model/units.ts` is what
 * the organisation's units are, and `agent/write/organisation.ts` is a family
 * of tools. A group naming `units` would refuse the model its own file.
 *
 * So these four are left out of every group and refused by a pattern that
 * reads the shape of the path: a specifier that climbs and then goes into the
 * module's folder — `../units/ChartPage`, `../../session/writeIn` — and
 * nothing else. `../units` on its own is a file beside the importer's folder,
 * which is why **a composed module has no barrel**: an `index.ts` there would
 * be reached by a specifier this pattern cannot tell from that file.
 * `build/layering.test.ts` holds both, and that there is none.
 */
const COMPOSED = ['session', 'units', 'guidance', 'organisation']

/** A specifier that climbs out of where it is written and into one of `modules`. */
const into = (modules) => `^(\\.\\./)+(?:${modules.join('|')})/`

/** The composed modules `from` may not import: every one its row does not name. */
const composedRefusedTo = (from) => COMPOSED.filter((to) => to !== from && !MAY_IMPORT[from].includes(to))

/**
 * A specifier into `to` that is not under `within`, or that climbs back out of
 * it with `..`: what a narrow edge still refuses. With `only`, a specifier
 * into `to` that is not exactly one of those files of `within`.
 */
const outside = ({ to, within, only }) => (only
  ? `(^|/)${to}(/(?!${within}/(${only.join('|')})$).*)?$`
  : `(^|/)${to}(/(?!${within}/).*|/${within}/(.*/)?\\.\\.(/.*)?)?$`)

const IMPORT_MATRIX = MODULES.map((from) => ({
  files: [`src/${from}/**/*.{ts,tsx}`],
  // Tests are exempt: a test reaching across the tree for a fixture is not the
  // coupling this guards against, and the alternative is a fixture module per
  // pair of modules. `app/testing/` is test code that happens not to end in
  // `.test`, and the composition is the one place that may name a filling.
  ignores: [
    '**/*.test.{ts,tsx}', '**/*.contract.ts', 'src/app/testing/**', 'src/app/composition.ts',
    ...(EXEMPT[from] ?? []),
  ],
  rules: {
    'no-restricted-imports': ['error', {
      paths: PURE.includes(from) ? barrelPaths(from) : [],
      patterns: [
        {
          group: MODULES
            .filter((to) => to !== from && !MAY_IMPORT[from].includes(to))
            .filter((to) => !COMPOSED.includes(to))
            .filter((to) => !(NARROW_EDGES[from] ?? []).some((edge) => edge.to === to))
            .flatMap((to) => [`**/${to}/**`, `**/${to}`]),
          message: WHY[from],
        },
        ...(composedRefusedTo(from).length > 0 ? [{ regex: into(composedRefusedTo(from)), message: WHY[from] }] : []),
        ...(NARROW_EDGES[from] ?? []).map((edge) => ({ regex: outside(edge), message: WHY[from] })),
        ...(PURE.includes(from) ? [{
          group: SCREEN_PACKAGES,
          message: 'This module computes; screen work belongs in a ui/ folder, in editor/ or in app/.',
        }, {
          group: ['**/ui/**'],
          message: 'This module computes; a page belongs to whoever draws it.',
        }] : []),
      ],
    }],
  },
}))

/**
 * A TRANSLATION SLICE IS A TABLE, AND NOTHING ELSE.
 *
 * Every module keeps its words in `strings/<language>.ts`, and the registry
 * (`i18n/strings.ts`) imports every one of them to compose the table `t()`
 * reads. So whatever reaches the registry reaches every slice — `app/`'s and
 * `editor/`'s included — and a process with no screen reaches the registry the
 * moment it wants a sentence in English. That is fine for as long as a slice is
 * data. The day one of them imports a helper, or reads `navigator` to pick a
 * shortcut's name, that process fails at its first import, in a place nobody
 * was looking.
 *
 * So a slice imports nothing it has to evaluate — the type of its English
 * twin, and that is all it ever needs — and names no global a node process
 * lacks; the files the registry is made of name none either.
 * `i18n/registry.test.ts` walks the registry and loads it in a plain node
 * process, which is what this rule is the early sentence for.
 *
 * After the matrix, because a later block's `no-restricted-imports` replaces an
 * earlier one's for the same files; nothing is lost by it, since a slice that
 * may import nothing is inside every row. The storage globals are repeated for
 * the same reason.
 */
const NO_BROWSER = ['window', 'document', 'navigator', 'self', 'location', 'globalThis'].map((name) => ({
  name,
  message: 'The registry and every slice load in a process with no browser: a word is a string, and choosing one belongs to whoever draws it.',
}))
const STORAGE_GLOBALS = [
  { name: 'localStorage', message: 'Storage goes through a ProjectStore or PreferencesStore (src/ports), implemented in src/adapters.' },
  { name: 'sessionStorage', message: 'Storage goes through a store from src/ports, implemented in src/adapters.' },
]
const TRANSLATION_SLICES = [
  {
    files: ['src/**/strings/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': ['error', {
        patterns: [{
          regex: '.*',
          allowTypeImports: true,
          message: 'A translation slice is a table: it may name its English twin\'s type and import nothing it would have to evaluate.',
        }],
      }],
      'no-restricted-globals': ['error', ...STORAGE_GLOBALS, ...NO_BROWSER],
    },
  },
  {
    files: ['src/i18n/strings.ts', 'src/i18n/strings.*.ts', 'src/i18n/interpolate.ts', 'src/i18n/languages.ts', 'src/i18n/table.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-globals': ['error', ...STORAGE_GLOBALS, ...NO_BROWSER] },
  },
]

/**
 * AN ENTRY OF THE SURFACE IS A LIST OF NAMES.
 *
 * A build composed from this one imports `src/composed/` and nothing else of
 * `src/` (ADR-0022, amended), so that a file behind it may move without that
 * build knowing. That holds for as long as an entry says, name by name, what
 * it offers and where each name is kept: `export { apply } from
 * '../../model/reducer'`. An `export *` offers whatever its file comes to
 * hold, a module's barrel offers its pages with its arithmetic — which is how
 * a process with no screen comes to load React — and a line of code in an
 * entry is a second place a thing is defined.
 *
 * So an entry holds re-exports by name from a file, and nothing else. One
 * entry, the renderer's boot, is an import for what it does, because the app's
 * boot has no name to offer. `build/composedSurface.test.ts` holds the rest:
 * that each name comes from the file that declares it, under its own name,
 * and that the whole is what `src/composed/SURFACE.txt` says it is.
 */
// A selector's pattern ends at the first slash it meets, so a slash is written `\\x2F`.
const NOT_A_FILE = '^(\\.\\.\\x2F)+[^\\x2F]+$|\\x2Findex$'
const SURFACE_ENTRIES = [
  {
    files: ['src/composed/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error',
        { selector: 'ExportAllDeclaration', message: 'An entry of the surface re-exports by name: `export *` offers whatever the file comes to hold.' },
        { selector: `:matches(ExportNamedDeclaration, ImportDeclaration)[source.value=/${NOT_A_FILE}/]`, message: 'An entry of the surface names the file that holds the name, never a module\'s barrel.' },
        { selector: ':matches(ExportNamedDeclaration, ImportDeclaration)[source.value=/^(?!\\.\\.\\x2F\\.\\.\\x2F)/]', message: 'An entry of the surface names a file of a module, never another entry: a name is offered once.' },
        { selector: 'ExportNamedDeclaration[source=null], ExportDefaultDeclaration', message: 'An entry of the surface holds no code: declare it in its module and re-export it here by name.' },
        { selector: 'ImportDeclaration[specifiers.length>0]', message: 'An entry of the surface imports nothing to use: it re-exports by name.' },
        { selector: 'Program > :not(ExportNamedDeclaration, ExportAllDeclaration, ExportDefaultDeclaration, ImportDeclaration)', message: 'An entry of the surface holds no code: a re-export by name, and nothing else.' },
      ],
    },
  },
]

/**
 * THE SIZE OF A UNIT.
 *
 * A function's cyclomatic complexity at most 25, and at most 150 lines of
 * code, not counting blank lines and comments. On 26 September 2026 the five units
 * that held the product's decision logic went from 155, 150, 128, 127 and 115
 * down to single figures by dispatching on a table and extracting the pieces; this
 * is what keeps that from growing back, and keeps the next one from starting.
 * Tests are held to the complexity and not to the length: a `describe` is one
 * function as long as its cases, and so is the desktop's smoke run.
 *
 * **The units already over either line are listed, each at its own measure**
 * — the file's largest, the day this was written — so nothing listed can grow
 * and nothing new can arrive over the line. It is a ratchet, not an amnesty:
 * `build/unitSize.test.ts` fails when a listed file measures less than its
 * entry, so a unit made smaller takes its number down with it, and one that
 * no longer needs an entry loses it. Adding a file here, or raising a number,
 * is a decision said in the commit that does it.
 */
export const MOST_COMPLEX = 25
export const LONGEST_FUNCTION = 150

/** The units over the line on 26 September 2026: each file's largest, by rule. */
export const GROWN = {
  'src/agent/answer.ts': { complexity: 98, lines: 313 },
  'src/agent/handle.ts': { complexity: 27 },
  'src/agent/shell.ts': { complexity: 41 },
  'src/agent/tools.ts': { complexity: 33 },
  'src/organisation/OrganisationScreen.tsx': { complexity: 47, lines: 162 },
  'src/organisation/organisationPages.ts': { complexity: 30 },
  'src/app/useModelSession.ts': { lines: 364 },
  'src/documentation/bpmn.ts': { complexity: 31 },
  'src/documentation/ui/BpmnBlock.tsx': { complexity: 41 },
  'src/documentation/ui/DocumentationPage.tsx': { complexity: 26 },
  'src/editor/EditorToolbar.tsx': { complexity: 26, lines: 181 },
  'src/editor/canvas/DiagramCanvas.tsx': { complexity: 29, lines: 1007 },
  'src/editor/canvas/DomainGroupLayer.tsx': { lines: 188 },
  'src/editor/canvas/Layer7Canvas.tsx': { lines: 189 },
  'src/editor/canvas/ZoneLayer.tsx': { lines: 203 },
  'src/editor/edges/FloatingEdge.tsx': { complexity: 57, lines: 471 },
  'src/editor/graph.ts': { complexity: 37 },
  'src/editor/use-canvas-shortcuts.ts': { complexity: 33 },
  'src/editor/useEditorState.ts': { lines: 726 },
  'src/model/activity.ts': { complexity: 55 },
  'src/model/platformReport.ts': { complexity: 26 },
  'src/model/relations.ts': { complexity: 26 },
  'src/model/technologyLandscape.ts': { complexity: 39 },
  'src/observations/ui/ObservationForm.tsx': { lines: 157 },
  'src/observations/ui/ObservationsPage.tsx': { complexity: 68, lines: 462 },
  'src/observations/ui/SolutionPicture.tsx': { lines: 213 },
  'src/observations/ui/SolutionReaders.tsx': { complexity: 33, lines: 152 },
  'src/observations/ui/WhyLadder.tsx': { complexity: 39 },
  'src/observations/ui/useAnalysisForms.tsx': { lines: 173 },
  'src/projects/documentSession.ts': { complexity: 34 },
  'src/adapters/folder/format/folderFormat.ts': { complexity: 32 },
  // Over the line with version 4, set at what they measure on 7 November 2026 (said in the commit): the frame's and the address's
  // one answer per page and per place, and a few hooks at 153 and 154 lines. Each goes down when it is taken apart.
  'src/agent/place.ts': { complexity: 35 },
  'src/agent/screen.ts': { complexity: 26 },
  'src/session/initialPage.ts': { complexity: 26 },
  'src/app/frame/AppFrame.tsx': { complexity: 33 },
  'src/app/history/useProjectHistory.ts': { lines: 153 },
  'src/app/main.tsx': { complexity: 33 },
  'src/app/useShellAgent.ts': { complexity: 41 },
  'src/app/useShellCommands.ts': { complexity: 26 },
  'src/app/useWorkspaceAgentView.ts': { complexity: 26 },
  'src/app/useWorkspaceCommands.ts': { complexity: 29 },
  'src/people/ui/PersonRefField.tsx': { complexity: 28 },
  'src/projects/copyCounts.ts': { complexity: 35 },
  'src/widgets/kit/GuideDock.tsx': { complexity: 28 },
}

const functionLines = (max) => ['error', { max, skipBlankLines: true, skipComments: true }]

const UNIT_SIZE = [
  {
    files: ['src/**/*.{ts,tsx}', 'electron/**/*.ts'],
    rules: { complexity: ['error', MOST_COMPLEX] },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'electron/**/*.ts'],
    // The desktop's smoke run is a test that ships in main, one check after
    // another, and is as long as its checks for the reason a `describe` is.
    ignores: ['**/*.test.{ts,tsx}', '**/*.contract.ts', '**/testing/**', 'electron/main/smoke.ts'],
    rules: { 'max-lines-per-function': functionLines(LONGEST_FUNCTION) },
  },
  ...Object.entries(GROWN).map(([file, grown]) => ({
    files: [file],
    rules: {
      ...(grown.complexity ? { complexity: ['error', grown.complexity] } : {}),
      ...(grown.lines ? { 'max-lines-per-function': functionLines(grown.lines) } : {}),
    },
  })),
]

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // `build/drawio/` is the pruned editor a build fetches. It is not our
    // source, and linting its bundles exhausts the process.
    ignores: ['dist/**', 'node_modules/**', 'public/**', '*.config.ts', '*.config.js', 'build/drawio/**'],
  },
  {
    rules: {
      // `ignoreRestSiblings` permits the one idiom that needs it: omitting a
      // property by destructuring it away (`const { color: _c, ...rest } = x`).
      // Narrower than a `^_` varsIgnorePattern, which would excuse every unused
      // local that happened to be named with a leading underscore. It came from
      // the editor's config and is the better of the two, so it is now the rule
      // everywhere.
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    /**
     * **Promises, checked with the types.** The renderer is a window that
     * saves, loads, watches a folder and answers an agent, and the main
     * process is the other end of every one of those: a promise nobody awaits
     * and nobody catches is a failure that happened and was never said —
     * in the renderer an unhandled rejection in a console nobody reads, in
     * main one that takes the process with it. None of the three is visible
     * without the types, which is why they are here and not in
     * `tseslint.configs.recommended`.
     *
     * A promise deliberately left running is written `void`, with its
     * rejection handled on the line or a comment saying who handles it (the
     * convention *A failure has somewhere to go* in CLAUDE.md asks the same);
     * a disable comment is not an answer to any of these.
     */
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    // The renderer's program, `tsconfig.json`, which the project service
    // finds for itself.
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // Main, the preload and the build's own code are the second program,
    // `tsconfig.electron.json`, and the project service only ever looks for a
    // file named `tsconfig.json` — so these are pointed at theirs by name.
    files: ['electron/**/*.ts', 'build/**/*.ts'],
    languageOptions: {
      parserOptions: { project: './tsconfig.electron.json', tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // The outside world belongs in an adapter. Once `localStorage` sits in an
    // ordinary file, the assumption "this runs in a browser" seeps through the
    // whole tree, and a second target (phase 6) stops being a layer and becomes
    // a search.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/adapters/**'],
    rules: {
      'no-restricted-globals': ['error',
        { name: 'localStorage', message: 'Storage goes through a ProjectStore or PreferencesStore (src/ports), implemented in src/adapters.' },
        { name: 'sessionStorage', message: 'Storage goes through a store from src/ports, implemented in src/adapters.' },
        { name: 'indexedDB', message: 'Where work is kept goes through the repositories (src/ports), implemented in src/adapters.' },
        { name: 'IDBKeyRange', message: 'Where work is kept goes through the repositories (src/ports), implemented in src/adapters.' },
      ],
      'no-restricted-properties': ['error',
        { object: 'window', property: 'localStorage', message: 'Storage goes through src/ports + src/adapters.' },
        { object: 'window', property: 'indexedDB', message: 'Where work is kept goes through the repositories (src/ports), implemented in src/adapters.' },
        { object: 'window', property: 'showSaveFilePicker', message: 'File access goes through the DocumentGateway (src/ports).' },
        { object: 'window', property: 'showOpenFilePicker', message: 'File access goes through the DocumentGateway (src/ports).' },
      ],
    },
  },
  {
    // The three folders `scripts/spdx.mjs` writes into; anything else in the
    // tree is data, config or build output.
    files: ['src/**/*.{ts,tsx}', 'electron/**/*.{ts,tsx}', 'scripts/**/*.{mjs,cjs,ts}'],
    ignores: ['**/*.d.ts'],
    plugins: { licence: licenceHeader },
    rules: { 'licence/header': 'error' },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { layering: knownModule },
    rules: { 'layering/known-module': 'error' },
  },
  ...IMPORT_MATRIX,
  {
    // The composition root is outside the matrix, because it is the one file
    // that may name a filling; its own tree's surface is not one.
    files: ['src/app/composition.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['**/composed/**'], message: 'The surface is for a build composed from this one: nothing in this tree imports it.' }],
      }],
    },
  },
  ...TRANSLATION_SLICES,
  ...SURFACE_ENTRIES,
  ...UNIT_SIZE,

)
