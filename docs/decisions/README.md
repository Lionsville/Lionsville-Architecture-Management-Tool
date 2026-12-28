# Decision records

What this repository decided, one record each, numbered in the order they were
written. A change that alters behaviour, adds a seam or settles a name gets a
record, or amends the one it extends (`CONTRIBUTING.md`). A record may decide
what is built next as well as record what was built; the manuals and the
READMEs say only what is built.

## The shape of a record

A title, `# ADR-NNNN — <what was decided>`, then the header, then *Context and
Problem Statement*, *Decision Drivers*, *Considered Options*, *Decision
Outcome* and *Consequences*: the same headings as the record before it. A
later change to its own decision is a dated amendment in the record itself,
never a silent edit.

## Before the build, and after

A record may be accepted before what it decides is built. Its status says
where the build stands:
- **`accepted, <date>; not yet built`:** decided, and being built.
- **`as built, <date>, <part>`:** added as each part lands. A section says
  what was built, and where the build departed from the text and why.
- **`implemented, <date>`:** added when the build is done.
  Built in a release not yet cut, it says which, `(3.7.0, not yet
  released)`, and the parenthesis goes when that release is published.

**Unbuilt records do not pile up.** A record accepted ahead of its build is
one somebody is building. One that nobody is building any more is superseded
by the record that replaces it, or marked `withdrawn, <date>: <why>`. It is
not left standing as if it were still the plan.

The header is a list of fields, one per line, continued with two spaces:

| Field | On which record | What it says |
|---|---|---|
| `Status` | every one | `accepted`, and after a semicolon any dated amendment the record carries of its own |
| `Date` | every one | the day it was accepted, `YYYY-MM-DD` |
| `Deciders` | every one | who decided |
| `Supersedes` | the later record | the earlier record, or the part of it by section, that this one replaces |
| `Superseded-by` | the earlier record | the mirror: the later record, whether in part or in whole, its date, and what it replaced |
| `Extends` | the later record | an earlier record this one adds to without replacing anything of it |
| `Closes` | the later record | a question an earlier record left open, now answered |

## Superseded, in part or in whole

**A record that has been superseded says so in its header**, so a reader who
opens it is told before the first paragraph that part of it is no longer the
rule. The two ends are written together, in the commit that lands the later
record: `Supersedes:` on the new one, and on the old one

```
* Superseded-by: ADR-0014, in part, 2026-09-15 — §1's closed category is
  replaced by a three-value archetype …
```

— one line per superseding record, the number, *in part* or *in whole*, the
later record's date, and what it replaced in the old record's own terms. A
record superseded in part stays `accepted`: the rest of it still holds. A
record superseded in whole becomes `superseded` — the same status and the same
relation, `supersededBy`, that the app's own decision records carry — and none
is, yet. Inside the text, where a section no longer holds, a short italic note
at that section (*Superseded in part by ADR-0014: …*, *Amended by ADR-0028*)
says what replaced it; the header is the index of those notes, never a
substitute for them.

`Extends` and `Closes` are not supersessions and have no mirror field: a record
extended is still wholly true, and a question closed was never a decision. The
earlier record may say *Closed by ADR-NNNN* beside the open question, as
ADR-0009 does.

Until 27 September 2026 some records said `Amends:` where they replaced a
clause of another, and the earlier record carried the fact as prose under its
status (*Superseded in part, … by*, *Amended, … by*). Those are the fields above
now, with their words unchanged.

## The records

| # | Decision | Date | Superseded by |
|---|---|---|---|
| [0001](0001-dissolve-the-editor-package.md) | Dissolve the editor package into modules | 2026-09-06 | — |
| [0002](0002-commands-as-the-unit-of-change.md) | Commands as the unit of change | 2026-09-06 | [0028](0028-a-command-says-what-it-may-carry.md) in part |
| [0003](0003-a-working-directory-of-text-files.md) | A working directory of text files | 2026-09-06 | [0018](0018-one-file-and-it-is-the-working-set.md) in part; [0031](0031-storage-behind-repositories.md) in part |
| [0004](0004-what-a-large-landscape-costs.md) | What a large landscape costs | 2026-09-06 | — |
| [0005](0005-preferences-and-what-you-are-working-from.md) | Preferences, in three scopes, and a top bar that says where you are | 2026-09-07 | [0023](0023-a-sealed-working-file-from-any-home.md) in part |
| [0006](0006-release-channels.md) | Release channels: stable, and beta | 2026-09-07 | [0030](0030-a-build-with-a-feed-updates-itself.md) in part |
| [0007](0007-an-agent-as-a-peer-of-the-menu.md) | An agent as a peer of the menu: an MCP server that speaks commands | 2026-09-07 | [0018](0018-one-file-and-it-is-the-working-set.md) in part |
| [0008](0008-history-per-thing-and-a-way-back.md) | History per thing, and a way back that is itself history | 2026-09-08 | [0031](0031-storage-behind-repositories.md) in part |
| [0009](0009-time-a-transition-and-a-document-that-computes.md) | Time on the facts, a transition as a record, and a document that computes | 2026-09-08 | [0027](0027-looking-at-another-day-is-not-an-edit.md) in part; [0031](0031-storage-behind-repositories.md) in part |
| [0010](0010-a-replacement-as-one-gesture.md) | A replacement as one gesture, and the interfaces as the plan | 2026-09-08 | — |
| [0011](0011-an-agent-can-do-what-a-person-can.md) | An agent can do what a person can, and knows what stuck | 2026-09-08 | [0036](0036-an-operating-model-units-and-a-register-of-people.md) in part |
| [0012](0012-a-federated-model.md) | A federated model: scopes, one identity, and views apart from geometry | 2026-09-10 | [0016](0016-a-laid-out-view-is-a-tab.md) in part; [0018](0018-one-file-and-it-is-the-working-set.md) in part; [0031](0031-storage-behind-repositories.md) in part |
| [0013](0013-the-physical-view.md) | The physical view: a platform, what stands on it, and what it carries | 2026-09-15 | [0014](0014-the-technology-layer.md) in part; [0015](0015-the-technology-landscape.md) in part |
| [0014](0014-the-technology-layer.md) | The technology layer: services offered, platforms that deliver them | 2026-09-15 | [0015](0015-the-technology-landscape.md) in part; [0017](0017-what-hosting-implies.md) in part |
| [0015](0015-the-technology-landscape.md) | The technology landscape: one view over the layer | 2026-09-16 | [0016](0016-a-laid-out-view-is-a-tab.md) in part; [0020](0020-the-technology-landscape-is-where-technology-use-is-written.md) in part |
| [0016](0016-a-laid-out-view-is-a-tab.md) | A laid-out view is a tab, and the technology landscape is authored on | 2026-09-16 | — |
| [0017](0017-what-hosting-implies.md) | What hosting implies, and technology from the register | 2026-09-17 | [0020](0020-the-technology-landscape-is-where-technology-use-is-written.md) in part |
| [0018](0018-one-file-and-it-is-the-working-set.md) | One file out, and it is the working set | 2026-09-19 | — |
| [0019](0019-an-agent-drives-the-app.md) | An agent drives the app, and the person can stop it | 2026-09-19 | — |
| [0020](0020-the-technology-landscape-is-where-technology-use-is-written.md) | The technology landscape is where technology use is written | 2026-09-20 | — |
| [0021](0021-observations-and-what-lies-behind-them.md) | Observations, and what lies behind them | 2026-09-20 | [0032](0032-local-and-global-analysis-and-a-root-cause-said.md) in part, [0035](0035-merging-on-a-screen-of-its-own-across-the-tree.md) in part |
| [0022](0022-a-source-is-a-provider.md) | A source is a provider, and a step can come from another author | 2026-09-21 | [0031](0031-storage-behind-repositories.md) in part |
| [0023](0023-a-sealed-working-file-from-any-home.md) | A sealed working file, from any home, and settings that stay with the install | 2026-09-21 | — |
| [0024](0024-the-web-build-is-a-release.md) | The web build is a release, and it has an address | 2026-09-21 | [0030](0030-a-build-with-a-feed-updates-itself.md) in part |
| [0025](0025-where-a-working-file-lands-is-asked.md) | Where a working file lands is asked | 2026-09-22 | — |
| [0026](0026-solutions-and-whether-they-held.md) | Solutions, and whether they held | 2026-09-24 | [0032](0032-local-and-global-analysis-and-a-root-cause-said.md) in part |
| [0027](0027-looking-at-another-day-is-not-an-edit.md) | Looking at another day is not an edit | 2026-09-26 | — |
| [0028](0028-a-command-says-what-it-may-carry.md) | A command says what it may carry | 2026-09-26 | — |
| [0029](0029-every-record-says-what-it-is-to-a-search.md) | Every record says what it is to a search | 2026-09-27 | — |
| [0030](0030-a-build-with-a-feed-updates-itself.md) | A build with a feed updates itself, and the releases here carry no installers | 2026-09-28 | — |
| [0031](0031-storage-behind-repositories.md) | Storage behind repositories: the domain speaks no storage language | 2026-09-29 | — |
| [0032](0032-local-and-global-analysis-and-a-root-cause-said.md) | Local and global analysis, and a root cause that is said | 2026-09-30 | [0035](0035-merging-on-a-screen-of-its-own-across-the-tree.md) in part |
| [0033](0033-back-goes-to-the-place-before.md) | Back goes to the place before | 2026-10-01 | — |
| [0034](0034-a-drawing-is-a-view-and-points-at-the-model.md) | A drawing is a view, drawn in draw.io, and points at the model | 2026-10-08 | — |
| [0035](0035-merging-on-a-screen-of-its-own-across-the-tree.md) | Merging on a screen of its own, across the tree | 2026-10-08 | — |
| [0036](0036-an-operating-model-units-and-a-register-of-people.md) | An operating model, units as typed actors, and a register of people outside the history | 2026-10-11 | [0039](0039-reporting-lines-for-roles-in-units.md) in part |
| [0037](0037-comments-on-any-record.md) | Comments on any record, through one interface | 2026-10-16 | — |
| [0038](0038-an-observation-moves-and-a-bright-spot.md) | An observation moves to another scope, and a bright spot is analysed as a problem is | 2026-10-16 | — |
| [0039](0039-reporting-lines-for-roles-in-units.md) | Reporting lines for roles in units: solid or dotted, said on the unit type, overridden on a unit | 2026-10-16 | — |
| [0040](0040-an-agent-keeps-the-tree-and-maps-the-sheet.md) | The agent keeps the tree of scopes, and the sheet's functions are mapped to domains | 2026-10-18 | — |
| [0041](0041-principles-kept-where-they-apply-and-cited.md) | Architecture principles, kept where they apply, and cited by what follows or departs from them | 2026-10-25 | — |
| [0042](0042-a-topic-is-a-scope-relevant-to-others.md) | A topic is a scope that is relevant to other scopes, by dated links | 2026-10-25 | — |
| [0043](0043-building-blocks-evaluated-per-scope-and-documents-that-refer.md) | Building blocks, evaluated by each scope that adopts them, and documents that refer rather than copy | 2026-10-25 | — |
| [0044](0044-one-way-every-page-behaves.md) | One way every page behaves: under the bar, closed the same way, columns that widen, cards that open | 2026-10-25 | — |
| [0045](0045-one-design-system-tokens-and-a-kit.md) | One design system: tokens as the source, a kit the screens are composed from | 2026-11-07 | — |
| [0046](0046-a-numeric-scale-on-an-aspect.md) | A numeric scale on an aspect, and a function rated on it | 2026-11-07 | — |
| [0047](0047-a-confirmed-or-assumed-mark.md) | A confirmed or assumed mark on elements and lines | 2026-11-07 | — |
| [0048](0048-a-sheet-can-be-placed.md) | A sheet can be placed, and read as a poster | 2026-11-07 | — |
| [0049](0049-a-feature-may-be-composed-of-features.md) | A feature may be composed of features, below the shell | 2026-11-22 | — |
| [0050](0050-every-kind-of-record-is-described-once.md) | Every kind of record is described once | 2026-11-22 | — |
| [0051](0051-an-agent-writes-a-script.md) | An agent writes a script: read in one call, tried before it lands | 2026-11-22 | — |
| [0052](0052-a-role-is-described-and-a-duty-says-where-it-was-read.md) | A role is described, and a duty says who does the work and where it was read | 2026-11-24 | — |
| [0053](0053-a-canvas-engine-of-our-own.md) | A canvas engine of our own, and three depths of zoom | 2026-12-28 | — |
