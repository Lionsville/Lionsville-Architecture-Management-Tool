// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Format 20: where an application's layers stand (ADR-0053), read back as written
 * through the folder and the working file. A 19 reads as a 20 that says none of it.
 */
import { describe, expect, it } from 'vitest'
import type { DesignElement } from '../../../model/types'
import { bareScope } from '../../../projects/scope'
import type { ScopeSnapshot } from '../../../projects/scope'
import { SCOPE_FILE, SCOPE_FORMAT_VERSION, scopeFiles, scopeFromFolder } from './folderFormat'
import type { FolderFile } from './folderFormat'
import { openDocumentBytes, workingFileBytes } from './workingFile'

const textOf = (file: FolderFile) => ('text' in file ? file.text : new TextDecoder().decode(file.bytes))
const shop: DesignElement = {
  id: 'shop', kind: 'application', name: 'Shop', lifecycle: 'live', isManaged: true, aspects: {},
  categories: [{ name: 'API', row: 0 }, { name: 'Events', row: 0 }, { name: 'Data', row: 1 }, { name: 'Data > Raw', row: 0 }],
}

function scopeOf(element: DesignElement): ScopeSnapshot {
  const scope = bareScope('', 'Acme', 'organisation')
  return { ...scope, model: { ...scope.model, elements: [element] } }
}

describe('format 20', () => {
  it('is what a scope is written at now, one past 19', () => {
    expect(SCOPE_FORMAT_VERSION).toBe(19 + 1)
    const header = scopeFiles(scopeOf(shop)).find((file) => file.path === SCOPE_FILE)!
    expect(JSON.parse(textOf(header)).version).toBe(20)
  })

  it('reads the layers back as written, through the folder and the working file', () => {
    expect(scopeFromFolder(scopeFiles(scopeOf(shop)), '')!.model.elements).toEqual([shop])
    const held = scopeOf(shop)
    const opened = openDocumentBytes(workingFileBytes([held]), held)
    if (!opened.ok) throw new Error('did not open')
    expect(opened.scope.model.elements).toEqual([shop])
  })

  it('reads a 19, and writes an application that says no layers as it was', () => {
    const { categories: _none, ...plain } = shop
    const files = scopeFiles(scopeOf(plain))
    const old = files.map((file) => (file.path === SCOPE_FILE ? { path: file.path, text: textOf(file).replace('"version": 20', '"version": 19') } : file))
    const back = scopeFiles(scopeFromFolder(old, '')!)
    expect(back.map(textOf)).toEqual(files.map(textOf))
    expect(files.map(textOf).join('')).not.toContain('categories')
  })
})
