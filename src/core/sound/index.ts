/**
 * Pure TypeScript sound core: FSB5 container parsing plus FADPCM mono / PCM16
 * decode, encode and in-place sample slot replacement.
 *
 * Public API:
 *   parseFsb5(bytes, start?)                         -> Fsb5Document
 *   findFsb5Instances(bytes)                         -> Fsb5Document[]
 *   decodeSampleToInt16(fsbBytes, sample, start?)    -> Int16Array
 *   encodeSampleForSlot(bank, fsb, sample, pcm)      -> Uint8Array (exact slot length)
 *   replaceSampleInBank(bank, fsbStart, i, newSlot)  -> Uint8Array (copy)
 *   isEditableSample(sample, doc)                    -> boolean
 *   fsb5CodecName(mode) / fsb5Frequency(freqCode)    -> string / number
 *
 * Low-level FADPCM helpers live in ./fadpcm and are re-exported here as well.
 */

export * from './fadpcm'
export * from './fsb5'
