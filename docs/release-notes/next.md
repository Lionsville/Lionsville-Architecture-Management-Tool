# Release notes, next version — draft

*What has landed on `main` since 4.3.0 that a user would notice, in the user's
words. Pasted into the GitHub release when it is cut, and emptied then.*

## Fixed

- **A container view shows its own application's layers only.** Containers of
  another application drawn on the view, for the lines to them, no longer get
  layers there. *Layers by category* gives rows to the application's own
  containers and lays everything else out round them. The schematic files another
  application's containers under that application's name.
