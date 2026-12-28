# ADR-0053 — A canvas engine of our own, and three depths of zoom

* Status: accepted, 28 December 2026; implemented, 28 December 2026 (not yet released)
* Date: 2026-12-28
* Deciders: Wouter Simons
* Extends: ADR-0013 (the way down from a landscape), ADR-0016 (a view is a tab) and
  ADR-0045 (the canvas's libraries stay: no longer)

## Why

A board was drawn by React Flow, placed by ELK and routed by libavoid (WebAssembly).
Each is good at its own job, and together they decided what a board could be:

- **Zoom stopped at 60%**, because a card's name could not be read below it. A board of
  forty boxes did not fit the window, and *Fit* opened it on an empty corner.
- **The layout spent the board on labels.** ELK holds the whole width of a line's label
  free between two layers, twice, so a view of forty boxes came out 5,700 wide with
  seven per cent of it covered.
- **The lines were separated for labels too**, 32 px apart, and crossed without saying so.
- **The minimap was the bounds of the board and the window together**, so it changed scale
  as one panned and never read as the whole with a frame moving over it.
- **Three engines meant three sets of limits**: 150 lines a tier and no way to stop a
  pass, 400 boxes in a layout, and a measured-size dance to keep a card's handles.

## Decision

Four modules of our own replace them. Each is usable alone, and says what it takes.

| Module | What it is | Knows |
| --- | --- | --- |
| `src/flow/` | The canvas: viewport, nodes, lines, handles, selection, drag, resize, minimap | React. Never the model |
| `src/layout/router/` | Orthogonal routes round boxes, lanes, and where lines hop | Rectangles and points |
| `src/layout/arrange/` | Placement: layers, clusters, packing, the best of several by a score | Rectangles and links |
| `src/schematic/` | A view reduced to its bands, blocks and the main flows between them | The model |

React, MUI and the kit stay. ELK stays only where mermaid brings it, for a document's own
diagrams.

### Zoom has no floor a reader meets

A board zooms from 5% to 400% and *Fit* always shows all of it. What keeps a name readable
is not the floor but **what a card says at each distance**: near, everything; middle, name and
what it does; far, the name; and from *overview* down only the names of the bands, groups
and boundaries, held at their size on screen, with a card as a filled shape.

### Three depths, and a zoom suggests the next

A landscape holds applications, an application holds containers, and a container may hold
**components**. The third depth needs no change to what is stored: a `container` view
names the element it is about in `applicationElementId`, and that element may be a
component; what is inside it are components whose `parentId` is that component. A build
from before this record reads such a view as the container diagram it is.

A card with a view under it shows what is inside when there is room. **A zoom never opens a
view.** Close on such a card the board suggests the view under it, and far out of an inner
view the one above, and a press takes it; so do a double-click, the menu and ⌘↓ and ⌘↑.
Going in by zooming alone was built first and taken out: a zoom says how near a reader
stands, and one that also changed what was open took them somewhere they had not asked for.

### A schematic reading

Any board can be read as a schematic: actors across the top, the subject's layers as bands,
blocks inside a band, what is outside at the foot, and one arrow where many lines run the
same way. It is **derived**, from categories, groups, zones and the lines, so there is
nothing to keep in step and nothing new in the file.

### Lines

Orthogonal, square into a side, in lanes 14 px apart, fewest crossings and bends first.
Where two cross, the horizontal one hops over the other in a half arc.

## What does not change

The file. Placements, routes, attach sides, pins, label positions and who drew a route mean
what they meant, and a hand-drawn route is still never replaced by a pass.

## As built, 28 December 2026

- **The canvas** (`src/flow/`) keeps the shape of the calls the editor made. Its class
  names are its own, `lv-flow__*`: a suite outside this tree that reached for the old
  ones has to follow.
- **The layout** (`src/layout/arrange/`) draws an application's inside as layers where its
  containers carry a category: `Layer` or `Layer · Block`. People stand over it and what is
  outside under it. *Mixed* reads as *Auto* there, since it is about groups side by side.
- **A hand-drawn route is left alone, with one exception**: where a Tidy of the whole board
  leaves a bend more than 120 px outside everything on it, there is nothing left for the
  bend to go round, and the line is routed. A pinned one never is.
- **Only drawn lines are routed.** A row that hosts, and an interface that landed, used to
  take a lane nobody saw. A line that ends at an application's boundary is routed too.
- **Lines follow a card that moves, unless somebody switched that off** on the board
  (`autoRoute`; nothing said is on, where it was off). A card moved used to leave its lines at
  a slant. The lines beside them may shift a little to make room.
- **A label never leaves its own line.** Where it would cover a card or another label it
  slides along the line; it used to move up or down until it was clear.
- **Distances on a board**: from 150% a card shows the names of what is inside it, under its
  own name and two lines of what it is for; from 110% what it is for, in as many whole lines as
  fit, whether or not *Show* has descriptions up; from 70% what it is; from 55% its name and its
  state; from 30% its name alone; and under that the names of the bands, groups and layers.
- **What a box says stands from its top left down** on every kind, and its marks along its foot.
  Past 100% words grow slower than the box they are in, so coming closer makes room to say more.
- **A label with no room between two cards says its number** until it is pointed at or picked,
  rather than lie over what the cards say.
- **An application says where its layers stand** (`model/categories.ts`): `categories` on the
  element, a name and a row each. A container's category stays what says which it is in: a layer,
  or a layer and a block in it, `Serving > Search`. Layers in one row stand side by side, so a
  foundation can have three serving layers on top of it, and blocks are placed in their layer the
  same way. Tidy, the bands on the board, the schematic and the names on a card all read the one
  list. It is changed in the board's place, over the whole viewing area: one table with a picture
  beside it to drag them in, each change a step, and the board laid out by them on closing. An application that says nothing is laid out by its lines, as before. In the schematic
  the layers of a shared row show their parts without their blocks. It is format 20: an older
  build would drop the list on its way back, so it refuses the folder.
- **A band grows with what is in it** (`model/bandRoom.ts`): eight to a row or a column, the
  board growing along with it that far, and a next one past that. What stands beside a band that
  grew moves over by as much. Adding, the agent's tools and Tidy keep to the one rule.
- **A bend a person placed is let go by a Tidy** where the card it led square into has moved from
  in front of it. A pinned line never is.
- **Schematic** is chosen on the bar beside *Detailed*. It is the reader's, in this window,
  and nothing about the view. Export saves it as an SVG.
