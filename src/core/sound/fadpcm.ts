/**
 * FMOD FADPCM (FSB5 mode 16) mono codec — pure TypeScript, no dependencies.
 *
 * Bit layout of one 140-byte frame (all integers little-endian):
 *   0x00 u32  coefs   : 8 groups, 4 bits each -> coef table index ((value & 15) % 7)
 *   0x04 u32  shifts  : 8 groups, 4 bits each -> shift (0..15)
 *   0x08 s16  hist1   : predictor history at frame start
 *   0x0a s16  hist2   : predictor history at frame start
 *   0x0c 8 groups x (4 x u32 words); each word holds 8 4-bit nibbles (low nibble first)
 *
 * One frame carries 256 samples. Decoding a single sample:
 *   n      = nibble (0..15)
 *   sample = ((n << 28) >> (22 - shift))          // signed 32-bit arithmetic shift
 *   sample = (sample - hist2 * coef2 + hist1 * coef1) >> 6
 *   sample = clamp16(sample); hist2 = hist1; hist1 = sample
 *
 * Coefficients are [coef1, coef2]. Only indices 0..4 are real predictors; 5..7 are
 * zero pairs (the decoder maps 7 values through `% 7`).
 */

export const FADPCM_SAMPLES_PER_FRAME = 256
export const FADPCM_FRAME_BYTES = 140
export const FADPCM_GROUP_SAMPLES = 32
export const FADPCM_GROUPS_PER_FRAME = 8

/** [coef1, coef2] pairs addressed by `((nibble >> ...) & 15) % 7`. */
export const FADPCM_COEF_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [60, 0],
  [122, 60],
  [115, 52],
  [98, 55],
  [0, 0],
  [0, 0]
]

/**
 * Decoder excitation table: EXCITATIONS[shift][nibble] === ((nibble << 28) >> (22 - shift)).
 * Pre-computed once, exactly as the decoder's signed 32-bit shifts would produce.
 */
const EXCITATIONS: readonly Int32Array[] = buildExcitations()

function buildExcitations(): Int32Array[] {
  const rows: Int32Array[] = []
  for (let shift = 0; shift < 16; shift++) {
    const row = new Int32Array(16)
    for (let nibble = 0; nibble < 16; nibble++) {
      row[nibble] = (nibble << 28) >> (22 - shift)
    }
    rows.push(row)
  }
  return rows
}

/** Number of FADPCM bytes needed for `sampleCount` samples (whole 256-sample frames). */
export function fadpcmEncodedBytes(sampleCount: number, channels = 1): number {
  if (!Number.isInteger(sampleCount) || sampleCount < 0) {
    throw new RangeError(`FADPCM sampleCount 必须是非负整数，收到 ${sampleCount}`)
  }
  if (channels !== 1 && channels !== 2) throw new RangeError(`FADPCM channels must be 1 or 2, got ${channels}`)
  return Math.ceil(sampleCount / FADPCM_SAMPLES_PER_FRAME) * FADPCM_FRAME_BYTES * channels
}

function clamp16(value: number): number {
  return value > 32767 ? 32767 : value < -32768 ? -32768 : value
}

/**
 * Decode mono FADPCM frames from `data` (starting at `byteOffset`) into `sampleCount`
 * signed 16-bit PCM samples. The trailing samples of the last 256-sample frame are
 * discarded; frames are expected to be 140 bytes each and to fully fit in `data`.
 */
export function decodeFadpcmMono(data: Uint8Array, sampleCount: number, byteOffset = 0): Int16Array {
  if (!(data instanceof Uint8Array)) {
    throw new TypeError('decodeFadpcmMono: data 必须是 Uint8Array')
  }
  if (!Number.isInteger(sampleCount) || sampleCount < 0) {
    throw new RangeError(`FADPCM sampleCount 必须是非负整数，收到 ${sampleCount}`)
  }
  if (!Number.isInteger(byteOffset) || byteOffset < 0) {
    throw new RangeError(`FADPCM byteOffset 必须是非负整数，收到 ${byteOffset}`)
  }

  const out = new Int16Array(sampleCount)
  const frameCount = Math.ceil(sampleCount / FADPCM_SAMPLES_PER_FRAME)
  const byteLength = frameCount * FADPCM_FRAME_BYTES
  if (byteOffset + byteLength > data.length) {
    throw new RangeError(
      `FADPCM 数据不足：需要 ${byteLength} 字节（偏移 ${byteOffset}），实际只有 ${data.length} 字节`
    )
  }
  if (frameCount === 0) return out

  const view = new DataView(data.buffer, data.byteOffset + byteOffset, byteLength)
  let p = 0
  let written = 0

  for (let frame = 0; frame < frameCount; frame++) {
    const coefs = view.getUint32(p, true)
    const shifts = view.getUint32(p + 4, true)
    let hist1 = view.getInt16(p + 8, true)
    let hist2 = view.getInt16(p + 10, true)
    p += 12

    for (let g = 0; g < FADPCM_GROUPS_PER_FRAME; g++) {
      const coefIndex = ((coefs >>> (g * 4)) & 0x0f) % 7
      const shift = (shifts >>> (g * 4)) & 0x0f
      const coef = FADPCM_COEF_PAIRS[coefIndex]
      const coef1 = coef[0]
      const coef2 = coef[1]
      const excitation = EXCITATIONS[shift]

      for (let w = 0; w < 4; w++) {
        const word = view.getUint32(p, true)
        p += 4
        for (let k = 0; k < 8; k++) {
          const nibble = (word >>> (k * 4)) & 0x0f
          let sample = (excitation[nibble] - hist2 * coef2 + hist1 * coef1) >> 6
          sample = clamp16(sample)
          hist2 = hist1
          hist1 = sample
          if (written < sampleCount) out[written++] = sample
        }
      }
    }
  }

  return out
}

interface FadpcmGroupChoice {
  mse: number
  coefIndex: number
  shift: number
  nibbles: Uint8Array
  endHist1: number
  endHist2: number
}

/**
 * Encode one group of 32 samples. Brute-forces all 7 coefficient pairs x 16 shifts
 * and, for each candidate, picks the nibble (0..15) closest to the target sample at
 * every step while updating the predictor state exactly like the decoder does.
 * The candidate with the lowest sum of squared errors wins.
 */
function encodeFadpcmGroup(
  target: Int16Array,
  targetOffset: number,
  hist1: number,
  hist2: number
): FadpcmGroupChoice {
  let bestMse = Number.POSITIVE_INFINITY
  let bestCoefIndex = 0
  let bestShift = 0
  let bestNibbles: Uint8Array = new Uint8Array(FADPCM_GROUP_SAMPLES)
  let bestHist1 = hist1
  let bestHist2 = hist2

  for (let coefIndex = 0; coefIndex < FADPCM_COEF_PAIRS.length; coefIndex++) {
    const coef = FADPCM_COEF_PAIRS[coefIndex]
    const coef1 = coef[0]
    const coef2 = coef[1]

    for (let shift = 0; shift < 16; shift++) {
      const excitation = EXCITATIONS[shift]
      const nibbles = new Uint8Array(FADPCM_GROUP_SAMPLES)
      let a = hist1
      let b = hist2
      let mse = 0

      for (let k = 0; k < FADPCM_GROUP_SAMPLES; k++) {
        const wanted = target[targetOffset + k]
        const predictor = a * coef1 - b * coef2
        let bestNibble = 0
        let bestError = 0x7fffffff
        let bestSample = 0

        for (let nibble = 0; nibble < 16; nibble++) {
          const sample = clamp16((excitation[nibble] + predictor) >> 6)
          const diff = sample - wanted
          const error = diff * diff
          if (error < bestError) {
            bestError = error
            bestNibble = nibble
            bestSample = sample
          }
        }

        nibbles[k] = bestNibble
        b = a
        a = bestSample
        mse += bestError
      }

      if (mse < bestMse) {
        bestMse = mse
        bestCoefIndex = coefIndex
        bestShift = shift
        bestNibbles = nibbles
        bestHist1 = a
        bestHist2 = b
        if (mse === 0) break
      }
    }
  }

  return {
    mse: bestMse,
    coefIndex: bestCoefIndex,
    shift: bestShift,
    nibbles: bestNibbles,
    endHist1: bestHist1,
    endHist2: bestHist2
  }
}

/**
 * Encode mono signed 16-bit PCM to FADPCM frames (140 bytes per 256-sample frame,
 * so `fadpcmEncodedBytes(sampleCount)` bytes total).
 *
 * `pcm.length` may be shorter than `sampleCount`: the missing samples are encoded as
 * silence (zeros). `pcm.length > sampleCount` is an error. `sampleCount` does not need
 * to be a multiple of 256; the last frame is zero padded and the decoder trims it.
 */
export function encodeFadpcmMono(pcm: Int16Array, sampleCount = pcm.length): Uint8Array {
  if (!(pcm instanceof Int16Array)) {
    throw new TypeError('encodeFadpcmMono: pcm 必须是 Int16Array')
  }
  if (!Number.isInteger(sampleCount) || sampleCount < 0) {
    throw new RangeError(`FADPCM sampleCount 必须是非负整数，收到 ${sampleCount}`)
  }
  if (pcm.length > sampleCount) {
    throw new RangeError(`FADPCM 输入长度 ${pcm.length} 超过 sampleCount ${sampleCount}`)
  }
  if (sampleCount === 0) return new Uint8Array(0)

  const frameCount = Math.ceil(sampleCount / FADPCM_SAMPLES_PER_FRAME)
  const out = new Uint8Array(frameCount * FADPCM_FRAME_BYTES)
  const target = new Int16Array(frameCount * FADPCM_SAMPLES_PER_FRAME)
  target.set(pcm) // remaining target samples stay 0 (silence padding)
  const view = new DataView(out.buffer)

  let hist1 = 0
  let hist2 = 0
  let offset = 0

  for (let frame = 0; frame < frameCount; frame++) {
    const frameStart = offset
    offset += 12
    // The frame header stores the predictor state *before* the first group.
    const frameHist1 = hist1
    const frameHist2 = hist2
    let coefs = 0
    let shifts = 0

    for (let g = 0; g < FADPCM_GROUPS_PER_FRAME; g++) {
      const choice = encodeFadpcmGroup(
        target,
        frame * FADPCM_SAMPLES_PER_FRAME + g * FADPCM_GROUP_SAMPLES,
        hist1,
        hist2
      )
      hist1 = choice.endHist1
      hist2 = choice.endHist2
      coefs = (coefs | (choice.coefIndex << (g * 4))) >>> 0
      shifts = (shifts | (choice.shift << (g * 4))) >>> 0

      for (let w = 0; w < 4; w++) {
        let word = 0
        for (let k = 0; k < 8; k++) {
          word = (word | (choice.nibbles[w * 8 + k] << (k * 4))) >>> 0
        }
        view.setUint32(offset, word, true)
        offset += 4
      }
    }

    view.setUint32(frameStart, coefs, true)
    view.setUint32(frameStart + 4, shifts, true)
    view.setInt16(frameStart + 8, frameHist1, true)
    view.setInt16(frameStart + 10, frameHist2, true)
  }

  return out
}

/**
 * Decode stereo FADPCM (FSB5 mode 16, 2 channels). FSB5 interleaves channels by
 * 0x8c-byte frame blocks: frame 0 L, frame 0 R, frame 1 L, frame 1 R, ... Each block
 * is the regular 140-byte FADPCM mono frame with its own predictor state. Output is
 * interleaved L,R,L,R Int16 PCM with sampleCount frames per channel.
 */
export function decodeFadpcmStereo(data: Uint8Array, sampleCount: number, byteOffset = 0): Int16Array {
  if (!(data instanceof Uint8Array)) throw new TypeError('decodeFadpcmStereo: data must be Uint8Array')
  if (!Number.isInteger(sampleCount) || sampleCount < 0) throw new RangeError(`FADPCM invalid sampleCount ${sampleCount}`)
  if (!Number.isInteger(byteOffset) || byteOffset < 0) throw new RangeError(`FADPCM invalid byteOffset ${byteOffset}`)
  const frames = Math.ceil(sampleCount / FADPCM_SAMPLES_PER_FRAME)
  const required = frames * FADPCM_FRAME_BYTES * 2
  if (byteOffset + required > data.length) {
    throw new RangeError(`FADPCM stereo data too short: need ${required} bytes, have ${data.length - byteOffset}`)
  }
  const out = new Int16Array(sampleCount * 2)
  for (let f = 0; f < frames; f++) {
    const base = f * FADPCM_SAMPLES_PER_FRAME
    for (let ch = 0; ch < 2; ch++) {
      const mono = decodeFadpcmMono(data, FADPCM_SAMPLES_PER_FRAME, byteOffset + (f * 2 + ch) * FADPCM_FRAME_BYTES)
      const n = Math.min(FADPCM_SAMPLES_PER_FRAME, sampleCount - base)
      for (let i = 0; i < n; i++) out[(base + i) * 2 + ch] = mono[i]
    }
  }
  return out
}

/** Encode interleaved stereo Int16 PCM to interleaved stereo FADPCM frame blocks. */
export function encodeFadpcmStereo(pcm: Int16Array, sampleCount = Math.floor(pcm.length / 2)): Uint8Array {
  if (!(pcm instanceof Int16Array)) throw new TypeError('encodeFadpcmStereo: pcm must be Int16Array')
  if (!Number.isInteger(sampleCount) || sampleCount < 0) throw new RangeError(`FADPCM invalid sampleCount ${sampleCount}`)
  if (pcm.length > sampleCount * 2) throw new RangeError(`FADPCM stereo PCM length ${pcm.length} exceeds ${sampleCount * 2}`)
  const left = new Int16Array(sampleCount)
  const right = new Int16Array(sampleCount)
  for (let i = 0; i < sampleCount; i++) {
    left[i] = pcm[i * 2] ?? 0
    right[i] = pcm[i * 2 + 1] ?? 0
  }
  const l = encodeFadpcmMono(left, sampleCount)
  const r = encodeFadpcmMono(right, sampleCount)
  const out = new Uint8Array(l.length * 2)
  const frames = Math.ceil(sampleCount / FADPCM_SAMPLES_PER_FRAME)
  for (let f = 0; f < frames; f++) {
    out.set(l.subarray(f * FADPCM_FRAME_BYTES, (f + 1) * FADPCM_FRAME_BYTES), f * 2 * FADPCM_FRAME_BYTES)
    out.set(r.subarray(f * FADPCM_FRAME_BYTES, (f + 1) * FADPCM_FRAME_BYTES), (f * 2 + 1) * FADPCM_FRAME_BYTES)
  }
  return out
}
