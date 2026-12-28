import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseBlk } from '../../src/core/blk-cst'
import { getBlockMeta, getFieldMeta, isUnknownField } from '../../src/core/blk-schema'

describe('config.blk friendly schema', () => {
  it('has labels and explanations for every field and block in the real original config', () => {
    const text = readFileSync(path.resolve('tests', 'fixtures', 'config_original.blk'), 'utf8').replace(/^\uFEFF/, '')
    const doc = parseBlk(text)
    expect(doc.properties).toHaveLength(114)
    expect(doc.blocks).toHaveLength(10)
    const unknown = doc.properties.filter((p) => isUnknownField(p.parentPath, p.name)).map((p) => `${p.parentPath}.${p.name}`)
    expect(unknown).toEqual([])
    for (const b of doc.blocks) expect(getBlockMeta(b.name)).not.toBeNull()
    for (const p of doc.properties) {
      const meta = getFieldMeta(p.parentPath, p.name)
      expect(meta.label.length).toBeGreaterThan(0)
      expect(meta.help.length).toBeGreaterThan(4)
    }
    // Keys WT Studio itself inserts into an original config are explained too.
    expect(getFieldMeta('debug', 'testLocalization').label).toContain('自定义文本')
    expect(getFieldMeta('sound', 'enable_mod').help).toContain('sound/mod')
    expect(getFieldMeta('', 'use_eac').risk).toBe(true)
  })
})
