# Release notes, next version — draft

*What has landed on `main` since 4.2.0 that a user would notice, in the user's
words. Pasted into the GitHub release when it is cut, and emptied then.*

## The canvas is our own

The board, its layout and its lines no longer run on third-party libraries.

- **Zoom out as far as you like.** A board zooms from 5% to 400% and *Fit* always shows
  all of it. Cards say less as they get smaller, so names stay readable.
- **Tidy uses the space.** Boards come out two to six times smaller. A container diagram
  whose containers have a category is laid out in layers: people above, the outside below.
- **Cleaner lines.** Lines go round boxes, keep to lanes of their own, and hop over each
  other in a half arc where they cross. A label never leaves its line. They follow a card you
  move; switch that off per board under *Arrange*, *Route after every move*.
- **Cards that say more as you come closer.** Names stand at the top. From 110% a short
  description comes under them, and from 150% the containers inside, with the name and two
  lines of description kept above.
- **Bands that make room.** Add a ninth person, channel, external system or management tool,
  and its band starts a second row or column and grows. Everything beside it moves over.
- **A map that works.** It always shows the whole board, and your window as a frame on it
  to drag.
- **Schematic.** Any board can be read as a schematic: layers, blocks and the main flows
  between them. It is made from the model each time, and exports as an SVG.
- **Layers you arrange.** *Edit layers…* under *Arrange*, on the schematic and on an application
  lists its layers and the blocks in them in one table: add, rename and remove them, move
  containers between them, and put layers side by side. The board and the schematic follow. In a
  container's *Category* a block is typed as `Layer > Block`.
- **Components.** A container can have a diagram of its own, with the components in it.
  Close to a card with a view under it, the board offers to open it.

A board stays as it is until you press *Tidy*. **Saved work is brought to format 20**, which adds
where an application's layers stand: a build older than this one refuses a folder or a working file
saved by it, rather than lose them.

**For who automates the app:** the canvas's class names are `lv-flow__*`, where they were
`react-flow__*`.
