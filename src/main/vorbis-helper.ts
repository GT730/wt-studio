import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export interface WavInfo {
  pcm: Int16Array
  sampleRate: number
  channels: number
}

/** Build a standard 16-bit PCM RIFF/WAVE file. */
export function makeWav(pcm: Int16Array, sampleRate: number, channels: number): Buffer {
  const ch = channels === 2 ? 2 : 1
  const dataBytes = pcm.byteLength
  const out = Buffer.alloc(44 + dataBytes)
  out.write('RIFF', 0, 'ascii'); out.writeUInt32LE(36 + dataBytes, 4); out.write('WAVE', 8, 'ascii')
  out.write('fmt ', 12, 'ascii'); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(ch, 22)
  out.writeUInt32LE(sampleRate, 24); out.writeUInt32LE(sampleRate * ch * 2, 28); out.writeUInt16LE(ch * 2, 32); out.writeUInt16LE(16, 34)
  out.write('data', 36, 'ascii'); out.writeUInt32LE(dataBytes, 40)
  Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).copy(out, 44)
  return out
}

/** Parse PCM16 mono/stereo WAV produced by our helper. */
export function parseWav16(buf: Buffer): WavInfo {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('helper returned an invalid WAV')
  let pos = 12
  let format = 0, channels = 0, sampleRate = 0, bits = 0
  let data: Buffer | null = null
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4)
    const size = buf.readUInt32LE(pos + 4)
    const start = pos + 8
    const end = Math.min(buf.length, start + size)
    if (id === 'fmt ' && size >= 16) {
      format = buf.readUInt16LE(start); channels = buf.readUInt16LE(start + 2); sampleRate = buf.readUInt32LE(start + 4); bits = buf.readUInt16LE(start + 14)
    } else if (id === 'data') {
      data = buf.subarray(start, end)
    }
    pos = start + size + (size & 1)
  }
  if (format !== 1 || bits !== 16 || channels < 1 || channels > 2 || !data) throw new Error(`helper WAV unsupported (format=${format}, bits=${bits}, channels=${channels})`)
  const values = new Int16Array(Math.floor(data.length / 2))
  for (let i = 0; i < values.length; i++) values[i] = data.readInt16LE(i * 2)
  return { pcm: values, sampleRate, channels }
}

function runHelper(exe: string, args: string[], timeoutMs = 180000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const detail = `${stderr ?? ''}`.trim() || error.message
        reject(new Error(`Vorbis helper: ${detail}`))
      } else resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

async function tempDir(workDir: string): Promise<string> {
  await fs.mkdir(workDir, { recursive: true })
  return fs.mkdtemp(path.join(workDir, 'vorbis-'))
}

/**
 * Decode a Vorbis sample from an FSB5 document using the bundled Rust helper.
 * The helper (lewton) may return slightly fewer frames than the FSB5 header
 * sampleCount (Vorbis priming); pad/truncate to the exact slot frame count so the
 * renderer always gets a fixed length.
 */
export async function decodeVorbisFsb(exe: string, fsb: Buffer, sampleIndex: number, sampleCount: number, channels: number, workDir: string): Promise<Int16Array> {
  const dir = await tempDir(workDir)
  try {
    const inFsb = path.join(dir, 'in.fsb'); const outWav = path.join(dir, 'out.wav')
    await fs.writeFile(inFsb, fsb)
    await runHelper(exe, ['decode', inFsb, String(sampleIndex), outWav], 120000)
    const wav = parseWav16(await fs.readFile(outWav))
    if (wav.channels !== channels) throw new Error(`Vorbis decode channel mismatch: expected ${channels}, got ${wav.channels}`)
    const target = sampleCount * channels
    const out = new Int16Array(target)
    out.set(wav.pcm.subarray(0, Math.min(target, wav.pcm.length)))
    return out
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** Encode PCM to Vorbis and rebuild an FSB5 document with one sample replaced. */
export async function replaceVorbisFsb(exe: string, fsb: Buffer, sampleIndex: number, pcm: Int16Array, sampleRate: number, channels: number, sampleCount: number, workDir: string, quality = 0.5): Promise<Buffer> {
  const dir = await tempDir(workDir)
  try {
    const inFsb = path.join(dir, 'in.fsb'); const inWav = path.join(dir, 'in.wav'); const outFsb = path.join(dir, 'out.fsb')
    await fs.writeFile(inFsb, fsb)
    const target = sampleCount * channels
    const fixed = new Int16Array(target)
    fixed.set(pcm.subarray(0, Math.min(target, pcm.length)))
    await fs.writeFile(inWav, makeWav(fixed, sampleRate, channels))
    await runHelper(exe, ['replace', inFsb, String(sampleIndex), inWav, outFsb, String(quality)], 180000)
    return Buffer.from(await fs.readFile(outFsb))
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Replace one embedded FSB5 chunk inside an FMOD FEV `.assets.bank` container.
 * Top-level FEV is RIFF/FEV with FMT, LIST and SND chunks. The FSB5 sits inside a
 * SND chunk after optional alignment zeros and may be followed by zero padding;
 * prefix/suffix are kept and only the SND size and outer RIFF size are updated.
 */
export function replaceEmbeddedFsb(bank: Buffer, fsbStart: number, oldFsbLength: number, newFsb: Buffer): Buffer {
  if (bank.length < 12 || bank.toString('ascii', 0, 4) !== 'RIFF' || bank.toString('ascii', 8, 12) !== 'FEV ') throw new Error('不是 RIFF/FEV bank')
  let pos = 12
  while (pos + 8 <= bank.length) {
    const id = bank.toString('latin1', pos, pos + 4)
    const size = bank.readUInt32LE(pos + 4)
    const dataStart = pos + 8
    const dataEnd = dataStart + size
    if (dataEnd > bank.length) break
    if (id === 'SND ' && fsbStart >= dataStart && fsbStart + oldFsbLength <= dataEnd) {
      const prefix = bank.subarray(dataStart, fsbStart)
      const suffix = bank.subarray(fsbStart + oldFsbLength, dataEnd)
      let data = Buffer.concat([prefix, newFsb, suffix])
      if (data.length & 1) data = Buffer.concat([data, Buffer.from([0])])
      const chunkStart = pos
      const chunkEnd = dataEnd + (size & 1)
      const header = Buffer.alloc(8 + data.length)
      header.write('SND ', 0, 'ascii'); header.writeUInt32LE(data.length, 4); data.copy(header, 8)
      const out = Buffer.concat([bank.subarray(0, chunkStart), header, bank.subarray(chunkEnd)])
      out.writeUInt32LE(out.length - 8, 4)
      return out
    }
    pos = dataEnd + (size & 1)
  }
  throw new Error(`找不到包含 FSB5 的 SND 块（fsbStart=${fsbStart}, len=${oldFsbLength}）`)
}
