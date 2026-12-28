import { promises as fs } from 'node:fs'
import zlib from 'node:zlib'

/**
 * Minimal central-directory ZIP reader. We need it because the supplied sound
 * ZIP is 2.8 GB and we only want the few files under sound/mod; unzipping all
 * entries would be wasteful. Supports stored and deflate entries, no ZIP64.
 */

export interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
  isDirectory: boolean
}

async function readExactly(handle: fs.FileHandle, length: number, position: number): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(length)
  let read = 0
  while (read < length) {
    const r = await handle.read(buf, read, length - read, position + read)
    if (r.bytesRead <= 0) break
    read += r.bytesRead
  }
  return read === length ? buf : buf.subarray(0, read)
}

export async function listZipEntries(zipPath: string): Promise<ZipEntry[]> {
  const handle = await fs.open(zipPath, 'r')
  try {
    const stat = await handle.stat()
    const tailLen = Math.min(stat.size, 65557)
    const tailPos = stat.size - tailLen
    const tail = await readExactly(handle, tailLen, tailPos)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
    }
    if (eocd < 0) throw new Error('不是有效的 ZIP 文件（找不到中央目录）')
    const total = tail.readUInt16LE(eocd + 10)
    const cdSize = tail.readUInt32LE(eocd + 12)
    const cdOffset = tail.readUInt32LE(eocd + 16)
    if (cdOffset === 0xffffffff || cdSize === 0xffffffff) throw new Error('暂不支持 ZIP64')
    const cd = await readExactly(handle, cdSize, cdOffset)
    const entries: ZipEntry[] = []
    let p = 0
    for (let n = 0; n < total; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP 中央目录损坏')
      const method = cd.readUInt16LE(p + 10)
      const compressedSize = cd.readUInt32LE(p + 20)
      const uncompressedSize = cd.readUInt32LE(p + 24)
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      const localHeaderOffset = cd.readUInt32LE(p + 42)
      const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8')
      entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset, isDirectory: name.endsWith('/') })
      p += 46 + nameLen + extraLen + commentLen
    }
    return entries
  } finally {
    await handle.close()
  }
}

export interface ExtractedEntry {
  entry: ZipEntry
  data: Buffer
}

export async function extractZipEntries(zipPath: string, selected: ZipEntry[]): Promise<ExtractedEntry[]> {
  const handle = await fs.open(zipPath, 'r')
  try {
    const out: ExtractedEntry[] = []
    for (const entry of selected) {
      const header = await readExactly(handle, 30, entry.localHeaderOffset)
      if (header.length < 30 || header.readUInt32LE(0) !== 0x04034b50) throw new Error(`ZIP 本地头损坏：${entry.name}`)
      const nameLen = header.readUInt16LE(26)
      const extraLen = header.readUInt16LE(28)
      const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen
      const raw = await readExactly(handle, entry.compressedSize, dataOffset)
      let data: Buffer
      if (entry.method === 0) data = Buffer.from(raw)
      else if (entry.method === 8) data = zlib.inflateRawSync(raw)
      else throw new Error(`不支持的 ZIP 压缩方式 ${entry.method}：${entry.name}`)
      out.push({ entry, data })
    }
    return out
  } finally {
    await handle.close()
  }
}
