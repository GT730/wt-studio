import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import {
  decodeBlkValue,
  encodeBlkValue,
  getBlkProperty,
  parseBlk,
  replaceBlkValue,
  setBlkProperty
} from '../../src/core/blk-cst'

const ORIGINAL = path.resolve('tests', 'fixtures', 'config_original.blk')
const oldModded = path.resolve('tests', 'fixtures', 'config_modded_old.blk')
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

describe('BLK concrete syntax baseline', () => {
  it('parses the supplied clean config.blk without errors and preserves the text', () => {
    const text = readFileSync(ORIGINAL, 'utf8')
    const doc = parseBlk(text)
    expect(doc.errors).toEqual([])
    expect(doc.blocks).toHaveLength(10)
    expect(doc.blocks.map((b) => b.name)).toEqual(['debug', 'video', 'graphics', 'render', 'directx', 'gameplay', 'sound', 'download', 'launcher', 'yunetwork'])
    expect(doc.properties).toHaveLength(114)
    expect(doc.newline).toBe('\r\n')
    expect(text.split('\r\n')).toHaveLength(145)
    expect(getBlkProperty(doc, 'debug', 'testLocalization')).toBeUndefined()
    expect(getBlkProperty(doc, 'sound', 'enable_mod')).toBeUndefined()
    expect(getBlkProperty(doc, 'sound', 'fmod_sound_enable')?.valueRaw).toBe('yes')
    expect(decodeBlkValue(getBlkProperty(doc, 'video', 'resolution')!)).toBe('2560 x 1600')
    expect(decodeBlkValue(getBlkProperty(doc, 'graphics', 'ssaa')!)).toBe('1')
    // No-edit round-trip: the document object keeps the original string.
    expect(sha(doc.text)).toBe('cd25aefedde47cb25d8b39dbd2c0ec7dc82182288d55c3db8aaaa7de1d604174')
    expect(doc.hasFinalNewline).toBe(true)
  })

  it('parses the earlier already-modded config with CRLF and comments-like strings', () => {
    const text = readFileSync(oldModded, 'utf8')
    const doc = parseBlk(text)
    expect(doc.errors).toEqual([])
    expect(getBlkProperty(doc, 'debug', 'testLocalization')?.valueRaw).toBe('yes')
    expect(getBlkProperty(doc, 'sound', 'enable_mod')?.valueRaw).toBe('yes')
    expect(getBlkProperty(doc, 'sound', 'fmod_sound_enable')?.valueRaw).toBe('yes')
  })
})

describe('BLK span editing', () => {
  const original = readFileSync(ORIGINAL, 'utf8')

  it('inserts the two required switches only, preserving CRLF and all existing lines', () => {
    let text = original
    const a = setBlkProperty(text, 'debug', 'testLocalization', 'b', 'yes')
    expect(a.changed).toBe(true)
    text = a.text
    const b = setBlkProperty(text, 'sound', 'enable_mod', 'b', 'yes')
    expect(b.changed).toBe(true)
    text = b.text
    expect(parseBlk(text).errors).toEqual([])
    expect(text.split('\r\n')).toHaveLength(147) // 144 original lines + final empty + 2 inserted lines
    expect(text.split('\r\n').filter((l) => l === '  testLocalization:b=yes')).toHaveLength(1)
    expect(text.split('\r\n').filter((l) => l === '  enable_mod:b=yes')).toHaveLength(1)
    // Removing the two inserted lines gives back the original byte-for-byte.
    expect(text.replace('  testLocalization:b=yes\r\n', '').replace('  enable_mod:b=yes\r\n', '')).toBe(original)
    const d = parseBlk(text)
    expect(getBlkProperty(d, 'debug', 'testLocalization')?.valueRaw).toBe('yes')
    expect(getBlkProperty(d, 'sound', 'enable_mod')?.valueRaw).toBe('yes')
  })

  it('is idempotent when already enabled, and can disable with no without removing keys', () => {
    let text = setBlkProperty(original, 'debug', 'testLocalization', 'b', 'yes').text
    text = setBlkProperty(text, 'sound', 'enable_mod', 'b', 'yes').text
    expect(setBlkProperty(text, 'debug', 'testLocalization', 'b', 'yes').changed).toBe(false)
    const off = setBlkProperty(text, 'debug', 'testLocalization', 'b', 'no')
    expect(off.changed).toBe(true)
    expect(getBlkProperty(parseBlk(off.text), 'debug', 'testLocalization')?.valueRaw).toBe('no')
    expect(off.text.split('\r\n')).toHaveLength(147)
  })

  it('replaces only the selected value span and keeps inline comments', () => {
    const text = 'foo:r = 1.5   //keep me\r\nbar:t="hello"\r\n'
    const doc = parseBlk(text)
    const p = doc.properties.find((x) => x.name === 'foo')!
    const next = replaceBlkValue(text, p, '2.25')
    expect(next).toBe('foo:r = 2.25   //keep me\r\nbar:t="hello"\r\n')
    expect(parseBlk(next).errors).toEqual([])
  })

  it('handles comments, quoted blocks, includes, i64, ip3 and duplicate blocks', () => {
    const text = [
      '// header comment//',
      'value:i64=1234567890123',
      '"DirectX 11"{',
      '  UUID:t="abc"',
      '  nested {',
      '    note:t=unquoted*',
      '    // inside //',
      '    vec:ip3=0, 1, 2',
      '    include ":/levels/test.blk"',
      '  }',
      '}',
      'repeat{\r\n  a:b=yes // trailing\r\n}',
      'repeat{\r\n  a:b=no\r\n}',
      ''
    ].join('\n')
    const doc = parseBlk(text)
    expect(doc.errors).toEqual([])
    expect(doc.blocks.filter((b) => b.name === 'DirectX 11')).toHaveLength(1)
    expect(doc.blocks.filter((b) => b.name === 'repeat')).toHaveLength(2)
    expect(doc.blocks.find((b) => b.name === 'DirectX 11')?.path).toBe('DirectX 11')
    expect(doc.properties.find((p) => p.name === 'value')?.valueRaw).toBe('1234567890123')
    expect(doc.properties.find((p) => p.name === 'vec')?.valueRaw).toBe('0, 1, 2')
    expect(doc.properties.find((p) => p.name === 'note')?.valueRaw).toBe('unquoted*')
    expect(doc.properties.find((p) => p.name === 'a')?.valueRaw).toBe('yes')
    expect(doc.properties.find((p) => p.name === 'a')?.line).toBe(13)
  })

  it('creates the missing debug/sound block when absent and keeps file newline style', () => {
    const text = 'language:t="Chinese"\nfoo:t="bar"\n'
    const r1 = setBlkProperty(text, 'debug', 'testLocalization', 'b', 'yes')
    expect(r1.createdBlock).toBe(true)
    expect(r1.text).toBe('language:t="Chinese"\nfoo:t="bar"\ndebug{\n  testLocalization:b=yes\n}\n')
    const r2 = setBlkProperty(r1.text, 'sound', 'enable_mod', 'b', 'no')
    expect(parseBlk(r2.text).errors).toEqual([])
    expect(getBlkProperty(parseBlk(r2.text), 'sound', 'enable_mod')?.valueRaw).toBe('no')
  })

  it('round-trips value encoding for t and booleans', () => {
    expect(decodeBlkValue({ type: 't', valueRaw: '"a\\"b"', quoted: true })).toBe('a"b')
    expect(encodeBlkValue('t', 'a"b')).toBe('"a\\"b"')
    expect(encodeBlkValue('b', 'yes')).toBe('yes')
  })
})
