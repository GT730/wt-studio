import { promises as fs } from 'node:fs'

export interface ZipWriteEntry {
  /** Forward-slash path inside the archive (no leading slash). */
  name: string
  /** Either in-memory bytes or an on-disk file to stream from. */
  data?: Buffer
  sourcePath?: string
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear())
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  }
}

/**
 * Minimal ZIP writer (store method, UTF-8 names). Sound banks are already compressed
 * containers, so recompressing them wastes CPU and disk I/O. Files are appended one
 * at a time so exporting a large override bank does not keep every bank in memory.
 */
export async function writeZip(targetPath: string, entries: Array<ZipWriteEntry & { modifiedAt?: Date }>): Promise<number> {
  const fh = await fs.open(targetPath, 'w')
  let offset = 0
  const central: Buffer[] = []
  const now = new Date()
  try {
    const write = async (buf: Buffer): Promise<void> => { await fh.write(buf); offset += buf.length }
    for (const entry of entries) {
      const data = entry.data ?? await fs.readFile(entry.sourcePath!)
      const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/').replace(/^\/+/, ''), 'utf8')
      const crc = crc32(data)
      const { time, date } = dosTime(entry.modifiedAt ?? now)
      const local = Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50, 0)
      local.writeUInt16LE(20, 4)          // version needed
      local.writeUInt16LE(0x0800, 6)      // UTF-8 filename
      local.writeUInt16LE(0, 8)           // store
      local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12)
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22)
      local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28)
      const localOffset = offset
      await write(local); await write(nameBuf); await write(data)
      const cd = Buffer.alloc(46)
      cd.writeUInt32LE(0x02014b50, 0)
      cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6)
      cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(0, 10)
      cd.writeUInt16LE(time, 12); cd.writeUInt16LE(date, 14)
      cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24)
      cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt16LE(0, 30); cd.writeUInt16LE(0, 32)
      cd.writeUInt16LE(0, 34); cd.writeUInt16LE(0, 36); cd.writeUInt32LE(0, 38)
      cd.writeUInt32LE(localOffset, 42)
      central.push(Buffer.concat([cd, nameBuf]))
    }
    const centralStart = offset
    for (const c of central) await write(c)
    const centralSize = offset - centralStart
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6)
    eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10)
    eocd.writeUInt32LE(centralSize, 12); eocd.writeUInt32LE(centralStart, 16)
    eocd.writeUInt16LE(0, 20)
    await write(eocd)
    return offset
  } finally {
    await fh.close()
  }
}
