// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The schematic reading of a view (ADR-0053): bands, the blocks in them, and the
 * main flows between them, derived from the model and laid out by arithmetic.
 *
 * Pure at the root — `schematicOf` reads, `layoutSchematic` places, `nearTo` says
 * what a part talks to — with the picture as one SVG and the view that draws it on
 * the canvas under `ui/`. Nothing here is stored, and nothing here knows the editor.
 */
export { schematicOf } from './schematic'
export type { SchematicOptions } from './schematic'
export { layoutSchematic } from './schematicLayout'
export type { LayoutOptions, SchematicLayout } from './schematicLayout'
export { nearTo } from './near'
export type { Near } from './near'
export type { DrawnFlow, Schematic, SchematicBand, SchematicBlock, SchematicFlow, SchematicLevel, SchematicLine, SchematicTile } from './types'
export { schematicSvg } from './ui/schematicExport'
export { SchematicView } from './ui/SchematicView'
export type { SchematicViewProps } from './ui/SchematicView'
