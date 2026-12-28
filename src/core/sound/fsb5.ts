/**
 * FSB5 container parsing + editing helpers (pure TypeScript, no Node/DOM dependencies
 * other than the standard TextDecoder global for UTF-8 sample names).
 *
 * Layout of an FSB5 v1 document (all integers little-endian):
 *
 *   0x00 char[4]  "FSB5"
 *   0x04 u32      version (1)
 *   0x08 u32      numSamples
 *   0x0c u32      sampleHeadersSize   (8-byte headers + per-sample metadata chunks)
 *   0x10 u32      nameTableSize
 *   0x14 u32      dataSize
 *   0x18 u32      mode                 (16 = FADPCM, 2 = PCM16, 15 = Vorbis, ...)
 *   0x1c .. 0x3c  reserved / hash / dummy (not needed for editing)
 *   0x3c          sample headers + metadata chunks (sampleHeadersSize bytes)
 *   ...           name table (nameTableSize bytes)
 *   ...           data area (dataSize bytes)
 *
 * Every sample starts with an 8-byte bitfield:
 *   bit 0       nextChunk       (a metadata chunk immediately follows the header)
 *   bits 1..4   freqCode
 *   bit 5       stereo flag     (0 -> mono, 1 -> stereo)
 *   bits 6..33  dataOffset      in 16-byte units, relative to the data area
 *   bits 34..63 sampleCount     (per channel)
 *
 * When bit 0 is set, a chain of metadata chunks follows *immediately after that sample's
 * header* (before the next sample header). A chunk is a u32:
 *   bit 0       nextChunk (another chunk of the same sample follows)
 *   bits 1..24  size in bytes
 *   bits 25..31 type
 * followed by `size` payload bytes. This is why the ten radio_click samples in
 * masterbank.assets.bank occupy 16 bytes each on disk (8 header + 4 chunk header +
 * 4 payload) even though each sample header itself is only 8 bytes.
 */

import {
  decodeFadpcmMono,
  decodeFadpcmStereo,
  encodeFadpcmMono,
  encodeFadpcmStereo,
  fadpcmEncodedBytes
} from './fadpcm'

export const FSB5_MAGIC = 'FSB5'
/** Bytes in a v1 FSB5 header (0x3c). */
export const FSB5_HEADER_SIZE = 60
export const FSB5_VERSION = 1
/** The stored 28-bit dataOffset counts 16-byte units. */
export const FSB5_DATA_OFFSET_UNIT = 16
/** Safety bound while scanning arbitrary containers. */
const FSB5_MAX_SAMPLES = 1_000_000

/** FSB5 codec modes -> readable names. Unknown modes keep their number. */
const FSB5_CODEC_NAMES: Readonly<Record<number, string>> = {
  0: 'None',
  1: 'PCM8',
  2: 'PCM16',
  3: 'PCM24',
  4: 'PCM32',
  5: 'PCMFLOAT',
  6: 'GCADPCM',
  7: 'IMAADPCM',
  8: 'VAG',
  9: 'HEVAG',
  10: 'XMA',
  11: 'MPEG',
  12: 'CELT',
  13: 'AT9',
  14: 'XWMA',
  15: 'Vorbis',
  16: 'FADPCM',
  17: 'Opus'
}

/** FSB5 frequency codes -> sample rate in Hz. Unknown codes resolve to 0. */
const FSB5_FREQUENCIES: readonly number[] = [
  4000, 8000, 11000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 96000, 192000
]

export function fsb5CodecName(mode: number): string {
  return FSB5_CODEC_NAMES[mode] ?? `Unknown (mode ${mode})`
}

/** Resolve an FSB5 frequency code to Hz; 0 when the code is unknown. */
export function fsb5Frequency(freqCode: number): number {
  return FSB5_FREQUENCIES[freqCode] ?? 0
}

export class Fsb5ParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Fsb5ParseError'
  }
}

export class Fsb5CodecError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Fsb5CodecError'
  }
}

/** One metadata chunk attached to a sample header. Offsets are absolute in the parse buffer. */
export interface Fsb5SampleChunk {
  /** 7-bit chunk type (e.g. 13 = small sample property, 11 = often present for Vorbis). */
  type: number
  /** Payload size in bytes. */
  size: number
  /** Absolute offset of the 4-byte chunk header. */
  offset: number
  /** Absolute offset of the first payload byte. */
  payloadOffset: number
  /** Raw payload (a view into the buffer passed to parseFsb5; do not mutate through it). */
  payload: Uint8Array
}

export interface Fsb5Sample {
  index: number
  /** UTF-8 name from the name table, or `sample_<index>` when the file has none. */
  name: string
  /** Name as stored in the name table, or null when absent/empty. */
  rawName: string | null
  hasName: boolean
  /** Codec mode of the owning document (copied here so the sample can be decoded alone). */
  mode: number
  codec: string
  /** Raw 4-bit frequency code. */
  freqCode: number
  /** Resolved sample rate in Hz. */
  frequency: number
  /** 1 or 2. */
  channels: number
  /** Sample frames per channel contained in the slot (from the 30-bit header field). */
  sampleCount: number
  /**
   * Byte offset of the sample slot relative to the data area (the 28-bit field * 16).
   * This is the value to add to `fsb.start + fsb.dataStart`.
   */
  dataOffset: number
  /** Explicit byte-offset alias of `dataOffset` (kept for callers that want units clarity). */
  dataOffsetBytes: number
  /** Raw 28-bit field as stored (unit = 16 bytes). */
  dataOffsetUnits: number
  /** Slot length in bytes: next sample's offset (or dataSize for the last sample) - this offset. */
  dataLength: number
  /** Alias of `dataLength`. */
  slotLength: number
  /** Absolute offset of the slot in the buffer that was passed to parseFsb5. */
  slotStart: number
  /** Absolute end offset of the slot (slotStart + dataLength). */
  slotEnd: number
  /** Slot offset relative to the FSB5 document start: `dataStart + dataOffset`. */
  slotOffset: number
  /** Absolute offset of the FSB5 document that owns this sample. */
  fsbStart: number
  /** True when this sample can be decoded/encoded by this module (FADPCM mono or PCM16 1-2ch). */
  editable: boolean
  /** Why the sample is read-only, or null when editable. */
  readonlyReason: string | null
  /** Metadata chunk chain following this sample's 8-byte header. */
  metadata: Fsb5SampleChunk[]
}

export interface Fsb5Document {
  /** Absolute offset of the "FSB5" magic in the buffer passed to parseFsb5. */
  start: number
  /** Total FSB5 length in bytes: 60 + sampleHeadersSize + nameTableSize + dataSize. */
  length: number
  version: number
  mode: number
  codec: string
  numSamples: number
  sampleHeadersSize: number
  nameTableSize: number
  dataSize: number
  /** Offset of the sample header region relative to `start` (always 60). */
  sampleHeadersStart: number
  /** Offset of the name table relative to `start`. */
  nameTableStart: number
  /** Offset of the data area relative to `start`: 60 + sampleHeadersSize + nameTableSize. */
  dataStart: number
  /** Absolute offset of the data area (`start + dataStart`). */
  dataStartAbs: number
  samples: Fsb5Sample[]
}

interface RawSampleHeader {
  freqCode: number
  channels: number
  dataOffsetUnits: number
  sampleCount: number
  chunks: Fsb5SampleChunk[]
}

/**
 * Decide whether a sample is editable and, if not, why. This is the single source of
 * truth used both while parsing (`sample.editable` / `sample.readonlyReason`) and by
 * `isEditableSample` / encode / decode.
 *
 * Only FADPCM mono (mode 16) and PCM16 mono/stereo (mode 2) are writable. Everything
 * else (Vorbis, MPEG, Opus, stereo FADPCM, ...) is read-only.
 */
function sampleReadonlyReason(
  mode: number,
  channels: number,
  sampleCount: number,
  dataLength: number
): string | null {
  if (sampleCount <= 0) return '样本为空（sampleCount = 0）'

  if (mode === 16) {
    if (channels !== 1 && channels !== 2) {
      return `FADPCM 仅支持 1–2 声道（当前 ${channels} 声道）`
    }
    const required = fadpcmEncodedBytes(sampleCount, channels)
    if (dataLength < required) {
      return `FADPCM 数据槽不足：需要 ${required} 字节，实际 ${dataLength} 字节`
    }
    return null
  }

  if (mode === 2) {
    if (channels !== 1 && channels !== 2) {
      return `PCM16 仅支持 1–2 声道（当前 ${channels} 声道）`
    }
    const required = sampleCount * channels * 2
    if (dataLength < required) {
      return `PCM16 数据槽不足：需要 ${required} 字节，实际 ${dataLength} 字节`
    }
    return null
  }

  return `${fsb5CodecName(mode)} 为只读格式（仅支持 FADPCM 单/立体声与 PCM16）`
}

/** True when this sample uses a codec/layout this module can write back in place. */
export function isEditableSample(sample: Fsb5Sample, doc: Pick<Fsb5Document, 'mode'>): boolean {
  return sampleReadonlyReason(doc.mode, sample.channels, sample.sampleCount, sample.dataLength) === null
}

/**
 * Parse one FSB5 v1 document starting at `start` inside `bytes`.
 *
 * Throws Fsb5ParseError when the magic/version is wrong, the declared sizes overflow
 * the buffer, the sample header / metadata chain doesn't exactly cover
 * sampleHeadersSize, or sample slots are inconsistent. Only v1 headers (60 bytes) are
 * supported. `bytes` may be the whole bank or a slice; all absolute offsets in the
 * result refer to `bytes`.
 */
export function parseFsb5(bytes: Uint8Array, start = 0): Fsb5Document {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('parseFsb5: bytes 必须是 Uint8Array')
  }
  if (!Number.isInteger(start) || start < 0) {
    throw new RangeError(`parseFsb5: 非法的 start=${start}`)
  }
  if (start + FSB5_HEADER_SIZE > bytes.length) {
    throw new Fsb5ParseError(
      `FSB5 header 不完整：start=${start}，缓冲区只有 ${bytes.length} 字节`
    )
  }
  if (
    bytes[start] !== 0x46 || // F
    bytes[start + 1] !== 0x53 || // S
    bytes[start + 2] !== 0x42 || // B
    bytes[start + 3] !== 0x35 // 5
  ) {
    throw new Fsb5ParseError(`偏移 ${start} 处没有 FSB5 魔数`)
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u32 = (relativeOffset: number): number => view.getUint32(start + relativeOffset, true)

  const version = u32(4)
  if (version !== FSB5_VERSION) {
    throw new Fsb5ParseError(`不支持的 FSB5 版本 ${version}（仅支持 v1）`)
  }

  const numSamples = u32(8)
  const sampleHeadersSize = u32(12)
  const nameTableSize = u32(16)
  const dataSize = u32(20)
  const mode = u32(24)

  if (numSamples === 0) {
    throw new Fsb5ParseError('FSB5 不包含任何样本')
  }
  if (numSamples > FSB5_MAX_SAMPLES) {
    throw new Fsb5ParseError(`FSB5 样本数异常：${numSamples}`)
  }
  if (sampleHeadersSize < numSamples * 8) {
    throw new Fsb5ParseError(
      `sampleHeadersSize=${sampleHeadersSize} 容不下 ${numSamples} 个 8 字节样本 header`
    )
  }
  if (nameTableSize > 0 && nameTableSize < numSamples * 4) {
    throw new Fsb5ParseError(
      `nameTableSize=${nameTableSize} 容不下 ${numSamples} 个名称偏移`
    )
  }

  const totalLength = FSB5_HEADER_SIZE + sampleHeadersSize + nameTableSize + dataSize
  if (start + totalLength > bytes.length) {
    throw new Fsb5ParseError(
      `FSB5 内容越界：start=${start}, length=${totalLength}，需要 ${start + totalLength} 字节，` +
        `缓冲区只有 ${bytes.length} 字节`
    )
  }

  const sampleHeadersEndAbs = start + FSB5_HEADER_SIZE + sampleHeadersSize
  const nameTableStartAbs = sampleHeadersEndAbs
  const dataStart = FSB5_HEADER_SIZE + sampleHeadersSize + nameTableSize
  const dataStartAbs = start + dataStart

  // --- sample headers + per-sample metadata chunk chains ---------------------------
  const rawSamples: RawSampleHeader[] = []
  let cursor = start + FSB5_HEADER_SIZE

  for (let i = 0; i < numSamples; i++) {
    if (cursor + 8 > sampleHeadersEndAbs) {
      throw new Fsb5ParseError(`样本 ${i} 的 header 越出 sampleHeadersSize 区域`)
    }
    const lo = view.getUint32(cursor, true)
    const hi = view.getUint32(cursor + 4, true)
    cursor += 8

    let nextChunk = (lo & 1) === 1
    const freqCode = (lo >>> 1) & 0x0f
    const channels = ((lo >>> 5) & 1) === 1 ? 2 : 1
    const dataOffsetUnits = (((lo >>> 6) & 0x03ffffff) | ((hi & 0x3) << 26)) >>> 0
    const sampleCount = (hi >>> 2) >>> 0
    const chunks: Fsb5SampleChunk[] = []

    while (nextChunk) {
      if (cursor + 4 > sampleHeadersEndAbs) {
        throw new Fsb5ParseError(`样本 ${i} 的 metadata chunk header 越界`)
      }
      const chunkHeaderOffset = cursor
      const word = view.getUint32(cursor, true)
      cursor += 4
      const size = (word >>> 1) & 0x00ffffff
      const type = (word >>> 25) & 0x7f
      nextChunk = (word & 1) === 1
      if (cursor + size > sampleHeadersEndAbs) {
        throw new Fsb5ParseError(
          `样本 ${i} 的 metadata chunk (type=${type}, size=${size}) 越出 sampleHeadersSize 区域`
        )
      }
      chunks.push({
        type,
        size,
        offset: chunkHeaderOffset,
        payloadOffset: cursor,
        payload: bytes.subarray(cursor, cursor + size)
      })
      cursor += size
    }

    rawSamples.push({ freqCode, channels, dataOffsetUnits, sampleCount, chunks })
  }

  if (cursor !== sampleHeadersEndAbs) {
    throw new Fsb5ParseError(
      `样本 header/metadata 链只覆盖了 ${cursor - start - FSB5_HEADER_SIZE}/${sampleHeadersSize} 字节`
    )
  }

  // --- name table ------------------------------------------------------------------
  const names: (string | null)[] = new Array(numSamples).fill(null)
  if (nameTableSize > 0) {
    const decoder = new TextDecoder('utf-8')
    const nameTableEndAbs = nameTableStartAbs + nameTableSize
    for (let i = 0; i < numSamples; i++) {
      const relativeOffset = view.getUint32(nameTableStartAbs + i * 4, true)
      if (relativeOffset >= nameTableSize) continue
      const nameStart = nameTableStartAbs + relativeOffset
      let nameEnd = nameStart
      while (nameEnd < nameTableEndAbs && bytes[nameEnd] !== 0) nameEnd++
      if (nameEnd >= nameTableEndAbs) continue // unterminated: fall back to index name
      const text = decoder.decode(bytes.subarray(nameStart, nameEnd))
      if (text.length > 0) names[i] = text
    }
  }

  // --- samples + data slots --------------------------------------------------------
  const samples: Fsb5Sample[] = new Array(numSamples)
  for (let i = 0; i < numSamples; i++) {
    const raw = rawSamples[i]
    const dataOffsetBytes = raw.dataOffsetUnits * FSB5_DATA_OFFSET_UNIT
    const nextOffsetBytes =
      i + 1 < numSamples
        ? rawSamples[i + 1].dataOffsetUnits * FSB5_DATA_OFFSET_UNIT
        : dataSize

    if (dataOffsetBytes > dataSize || nextOffsetBytes > dataSize) {
      throw new Fsb5ParseError(
        `样本 ${i} 的 dataOffset 超出 dataSize（${dataOffsetBytes}..${nextOffsetBytes} > ${dataSize}）`
      )
    }
    if (nextOffsetBytes <= dataOffsetBytes) {
      throw new Fsb5ParseError(
        `样本 ${i} 的数据槽长度非正：${dataOffsetBytes}..${nextOffsetBytes}`
      )
    }

    const dataLength = nextOffsetBytes - dataOffsetBytes
    const slotOffset = dataStart + dataOffsetBytes
    const slotStart = start + slotOffset
    const slotEnd = slotStart + dataLength
    const rawName = names[i]
    const readonlyReason = sampleReadonlyReason(mode, raw.channels, raw.sampleCount, dataLength)

    samples[i] = {
      index: i,
      name: rawName ?? `sample_${i}`,
      rawName,
      hasName: rawName !== null,
      mode,
      codec: fsb5CodecName(mode),
      freqCode: raw.freqCode,
      frequency: fsb5Frequency(raw.freqCode),
      channels: raw.channels,
      sampleCount: raw.sampleCount,
      dataOffset: dataOffsetBytes,
      dataOffsetBytes,
      dataOffsetUnits: raw.dataOffsetUnits,
      dataLength,
      slotLength: dataLength,
      slotStart,
      slotEnd,
      slotOffset,
      fsbStart: start,
      editable: readonlyReason === null,
      readonlyReason,
      metadata: raw.chunks
    }
  }

  return {
    start,
    length: totalLength,
    version,
    mode,
    codec: fsb5CodecName(mode),
    numSamples,
    sampleHeadersSize,
    nameTableSize,
    dataSize,
    sampleHeadersStart: FSB5_HEADER_SIZE,
    nameTableStart: FSB5_HEADER_SIZE + sampleHeadersSize,
    dataStart,
    dataStartAbs,
    samples
  }
}

function findMagic(bytes: Uint8Array, from: number): number {
  let pos = from
  while (pos + 4 <= bytes.length) {
    const hit = bytes.indexOf(0x46, pos) // 'F'
    if (hit < 0 || hit + 4 > bytes.length) return -1
    if (bytes[hit + 1] === 0x53 && bytes[hit + 2] === 0x42 && bytes[hit + 3] === 0x35) {
      return hit
    }
    pos = hit + 1
  }
  return -1
}

/**
 * Find every valid FSB5 v1 document inside an arbitrary container (FEV/RIFF bank,
 * raw FSB, concatenated docs, ...). Works regardless of the 10/12-byte prefixes that
 * FEV `SND ` chunks place before the FSB5 magic; no container structure is assumed.
 *
 * A candidate only counts when `parseFsb5` accepts it: full header, a sample header /
 * metadata chain that exactly covers sampleHeadersSize, all names/slots in bounds and
 * all offsets consistent. After accepting a document the scan resumes at its end, so
 * a stray or even fully valid-looking `FSB5` byte sequence inside audio data cannot be
 * reported as a second instance.
 */
export function findFsb5Instances(bytes: Uint8Array): Fsb5Document[] {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('findFsb5Instances: bytes 必须是 Uint8Array')
  }
  const docs: Fsb5Document[] = []
  let pos = 0

  while (pos + FSB5_HEADER_SIZE <= bytes.length) {
    const hit = findMagic(bytes, pos)
    if (hit < 0 || hit + FSB5_HEADER_SIZE > bytes.length) break
    let doc: Fsb5Document | null = null
    try {
      doc = parseFsb5(bytes, hit)
    } catch {
      doc = null // not a valid FSB5: keep scanning from the next byte
    }
    if (doc) {
      docs.push(doc)
      pos = hit + doc.length
    } else {
      pos = hit + 1
    }
  }

  return docs
}

function hasFsb5MagicAt(bytes: Uint8Array, offset: number): boolean {
  return (
    offset >= 0 &&
    offset + 4 <= bytes.length &&
    bytes[offset] === 0x46 &&
    bytes[offset + 1] === 0x53 &&
    bytes[offset + 2] === 0x42 &&
    bytes[offset + 3] === 0x35
  )
}

/**
 * Resolve the absolute slot start for a sample inside `fsbBytes`.
 *
 * `start` is the offset of the FSB5 document inside `fsbBytes` (it must point at the
 * "FSB5" magic). When omitted, the original bank (where the document sits at
 * `sample.fsbStart`) and an FSB5-only slice (where its magic is at offset 0) are both
 * detected automatically. Pass `start` explicitly when `fsbBytes` is a slice with
 * extra leading/trailing bytes.
 */
function resolveSampleSlot(fsbBytes: Uint8Array, sample: Fsb5Sample, start?: number): number {
  let base: number
  if (start === undefined) {
    base = hasFsb5MagicAt(fsbBytes, sample.fsbStart) ? sample.fsbStart : 0
  } else {
    if (!Number.isInteger(start) || start < 0) {
      throw new RangeError(`decodeSampleToInt16: 非法的 start=${start}`)
    }
    if (!hasFsb5MagicAt(fsbBytes, start)) {
      throw new Fsb5CodecError(`decodeSampleToInt16: 偏移 ${start} 处不是 FSB5 文档`)
    }
    base = start
  }

  const slot = base + sample.slotOffset
  if (slot < 0 || slot + sample.dataLength > fsbBytes.length) {
    throw new Fsb5CodecError(
      `样本 "${sample.name}" 的数据槽越界：offset=${slot}, length=${sample.dataLength}, buffer=${fsbBytes.length}`
    )
  }
  return slot
}

/**
 * Decode one sample to signed 16-bit PCM.
 *
 * Supported: FADPCM mono (mode 16) and PCM16 (mode 2, mono or stereo). PCM16 stereo is
 * returned interleaved (L, R, L, R, ...) with `sampleCount * channels` values; every
 * other codec is read-only and throws Fsb5CodecError.
 *
 * `fsbBytes` is the buffer containing the sample (normally the bank itself); `start`
 * is the FSB5 document offset inside that buffer. When omitted, both the original
 * bank and an FSB5-only slice are auto-detected, so `decodeSampleToInt16(bank, sample)`
 * and `decodeSampleToInt16(fsbSlice, sample)` both work.
 */
export function decodeSampleToInt16(
  fsbBytes: Uint8Array,
  sample: Fsb5Sample,
  start?: number
): Int16Array {
  if (!(fsbBytes instanceof Uint8Array)) {
    throw new TypeError('decodeSampleToInt16: fsbBytes 必须是 Uint8Array')
  }
  const slot = resolveSampleSlot(fsbBytes, sample, start)

  if (sample.mode === 16) {
    if (sample.channels !== 1 && sample.channels !== 2) {
      throw new Fsb5CodecError(
        `无法解码样本 "${sample.name}"：FADPCM 仅支持 1–2 声道（当前 ${sample.channels} 声道）`
      )
    }
    const required = fadpcmEncodedBytes(sample.sampleCount, sample.channels)
    if (sample.dataLength < required) {
      throw new Fsb5CodecError(
        `无法解码样本 "${sample.name}"：FADPCM 数据槽不足（需要 ${required} 字节，实际 ${sample.dataLength} 字节）`
      )
    }
    return sample.channels === 2
      ? decodeFadpcmStereo(fsbBytes, sample.sampleCount, slot)
      : decodeFadpcmMono(fsbBytes, sample.sampleCount, slot)
  }

  if (sample.mode === 2) {
    if (sample.channels !== 1 && sample.channels !== 2) {
      throw new Fsb5CodecError(
        `无法解码样本 "${sample.name}"：PCM16 仅支持 1–2 声道（当前 ${sample.channels} 声道）`
      )
    }
    const valueCount = sample.sampleCount * sample.channels
    const required = valueCount * 2
    if (sample.dataLength < required) {
      throw new Fsb5CodecError(
        `无法解码样本 "${sample.name}"：PCM16 数据槽不足（需要 ${required} 字节，实际 ${sample.dataLength} 字节）`
      )
    }
    const view = new DataView(fsbBytes.buffer, fsbBytes.byteOffset + slot, required)
    const out = new Int16Array(valueCount)
    for (let i = 0; i < valueCount; i++) out[i] = view.getInt16(i * 2, true)
    return out
  }

  throw new Fsb5CodecError(
    `无法解码样本 "${sample.name}"：不支持 ${fsb5CodecName(sample.mode)}（mode=${sample.mode}）；` +
      '仅支持 FADPCM 单/立体声与 PCM16'
  )
}

/**
 * Encode PCM for an existing sample slot and return a buffer whose length is exactly
 * `sample.dataLength` — the bytes that belong at
 * `fsb.start + fsb.dataStart + sample.dataOffset` in the bank.
 *
 * - FADPCM mono: writes ceil(sampleCount / 256) * 140 bytes, then zero padding to the
 *   slot length. Extra PCM beyond sampleCount throws; shorter PCM is padded with zeros.
 * - PCM16: writes little-endian interleaved samples (mono, or stereo L/R for 2ch),
 *   zeros for missing values / trailing slot padding. `pcm.length` may be at most
 *   `sampleCount * channels` for PCM16; for mono that is simply `sampleCount`.
 *
 * The FSB5 header and every other sample are left untouched; this only produces the
 * new slot bytes. Use `replaceSampleInBank` to write them back without touching
 * anything else. Throws Fsb5CodecError for read-only codecs/layouts (Vorbis, MPEG,
 * stereo FADPCM, ...), and RangeError when pcm is too long or the slot is out of bounds.
 */
export function encodeSampleForSlot(
  bank: Uint8Array,
  fsb: Fsb5Document,
  sample: Fsb5Sample,
  pcm: Int16Array
): Uint8Array {
  if (!(bank instanceof Uint8Array)) {
    throw new TypeError('encodeSampleForSlot: bank 必须是 Uint8Array')
  }
  if (!(pcm instanceof Int16Array)) {
    throw new TypeError('encodeSampleForSlot: pcm 必须是 Int16Array')
  }

  const reason = sampleReadonlyReason(fsb.mode, sample.channels, sample.sampleCount, sample.dataLength)
  if (reason !== null) {
    throw new Fsb5CodecError(`无法写入样本 "${sample.name}"：${reason}`)
  }

  const slotStart = fsb.start + fsb.dataStart + sample.dataOffsetBytes
  const slotEnd = slotStart + sample.dataLength
  if (
    slotStart < 0 ||
    slotEnd > bank.length ||
    sample.dataOffsetBytes < 0 ||
    sample.dataOffsetBytes + sample.dataLength > fsb.dataSize
  ) {
    throw new Fsb5CodecError(
      `无法写入样本 "${sample.name}"：数据槽越界（offset=${slotStart}, length=${sample.dataLength}, bank=${bank.length}）`
    )
  }

  if (fsb.mode === 16) {
    if (pcm.length > sample.sampleCount * sample.channels) {
      throw new RangeError(
        `FADPCM 样本 "${sample.name}" 的 PCM 长度 ${pcm.length} 超过 sampleCount × channels ${sample.sampleCount * sample.channels}`
      )
    }
    const encoded = sample.channels === 2
      ? encodeFadpcmStereo(pcm, sample.sampleCount)
      : encodeFadpcmMono(pcm, sample.sampleCount)
    if (encoded.length > sample.dataLength) {
      throw new Fsb5CodecError(
        `FADPCM 样本 "${sample.name}" 的数据槽不足：需要 ${encoded.length} 字节，实际 ${sample.dataLength} 字节`
      )
    }
    const out = new Uint8Array(sample.dataLength)
    out.set(encoded)
    return out
  }

  // PCM16 mono or interleaved stereo.
  const valueCount = sample.sampleCount * sample.channels
  if (pcm.length > valueCount) {
    throw new RangeError(
      `PCM16 样本 "${sample.name}" 的 PCM 长度 ${pcm.length} 超过 ${valueCount}（sampleCount ${sample.sampleCount} × ${sample.channels} 声道）`
    )
  }
  const required = valueCount * 2
  if (sample.dataLength < required) {
    throw new Fsb5CodecError(
      `PCM16 样本 "${sample.name}" 的数据槽不足：需要 ${required} 字节，实际 ${sample.dataLength} 字节`
    )
  }
  const out = new Uint8Array(sample.dataLength)
  const view = new DataView(out.buffer)
  for (let i = 0; i < pcm.length; i++) view.setInt16(i * 2, pcm[i], true)
  return out
}

/**
 * Return a copy of `bank` with one sample slot replaced by `newSlot`; all other bytes
 * (FSB5 headers, metadata, name table, every other slot, container bytes) are
 * byte-identical. `newSlot.length` must equal the sample's slot length. The input
 * buffer is never mutated. `fsbStart` is the absolute offset of "FSB5" in the bank.
 */
export function replaceSampleInBank(
  bank: Uint8Array,
  fsbStart: number,
  sampleIndex: number,
  newSlot: Uint8Array
): Uint8Array {
  if (!(bank instanceof Uint8Array)) {
    throw new TypeError('replaceSampleInBank: bank 必须是 Uint8Array')
  }
  if (!(newSlot instanceof Uint8Array)) {
    throw new TypeError('replaceSampleInBank: newSlot 必须是 Uint8Array')
  }
  if (!Number.isInteger(sampleIndex)) {
    throw new RangeError(`replaceSampleInBank: 非法的 sampleIndex=${sampleIndex}`)
  }

  const fsb = parseFsb5(bank, fsbStart)
  if (sampleIndex < 0 || sampleIndex >= fsb.numSamples) {
    throw new RangeError(
      `replaceSampleInBank: sampleIndex ${sampleIndex} 超出范围 0..${fsb.numSamples - 1}`
    )
  }
  const sample = fsb.samples[sampleIndex]
  if (newSlot.length !== sample.dataLength) {
    throw new RangeError(
      `replaceSampleInBank: newSlot 长度 ${newSlot.length} 必须等于样本槽长度 ${sample.dataLength}`
    )
  }

  const slotStart = fsb.start + fsb.dataStart + sample.dataOffsetBytes
  if (slotStart < 0 || slotStart + newSlot.length > bank.length) {
    throw new Fsb5CodecError(
      `replaceSampleInBank: 样本槽越界（offset=${slotStart}, length=${newSlot.length}, bank=${bank.length}）`
    )
  }

  const out = new Uint8Array(bank) // copy; leaves the caller's bank untouched
  out.set(newSlot, slotStart)
  return out
}
