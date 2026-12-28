# 0053 — A canvas engine of our own, and three depths of zoom

Status: accepted, 28 December 2026; not yet built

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
