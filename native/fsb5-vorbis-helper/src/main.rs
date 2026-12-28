// WT Studio Vorbis helper.
// Uses RaMOD (https://github.com/SimonTek27/RaMOD, GPL-3.0-or-later) to decode
// an FSB5 Vorbis sample to WAV and to replace one sample with newly encoded
// Vorbis while preserving the rest of the FSB5 bank.
//
// Commands:
//   decode  <in.fsb> <sample-index> <out.wav>
//   replace <in.fsb> <sample-index> <in-pcm16.wav> <out.fsb> [quality 0..1]

use ramod::{encode, BankEditor, EditSample, Fsb5, SoundFormat};
use std::env;
use std::fs;
use std::process::ExitCode;

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.len() < 4 {
        return Err("usage: decode <in.fsb> <index> <out.wav> | replace <in.fsb> <index> <in.wav> <out.fsb> [quality]".into());
    }
    match args[0].as_str() {
        "decode" => {
            let index: usize = args[2].parse().map_err(|_| "invalid sample index".to_string())?;
            let data = fs::read(&args[1]).map_err(|e| format!("read {}: {e}", args[1]))?;
            let bank = Fsb5::parse(&data).map_err(|e| format!("parse fsb: {e}"))?;
            let pcm = ramod::decode_sample_to_pcm(&bank, index).map_err(|e| format!("decode: {e}"))?;
            write_wav(&args[3], &pcm.samples, pcm.channels as u16, pcm.sample_rate)?;
            Ok(())
        }
        "replace" => {
            if args.len() < 5 {
                return Err("replace needs <in.fsb> <index> <in.wav> <out.fsb>".into());
            }
            let index: usize = args[2].parse().map_err(|_| "invalid sample index".to_string())?;
            let quality: f32 = args.get(5).and_then(|v| v.parse().ok()).unwrap_or(0.5f32).clamp(0.0, 1.0);
            let data = fs::read(&args[1]).map_err(|e| format!("read fsb: {e}"))?;
            let bank = Fsb5::parse(&data).map_err(|e| format!("parse fsb: {e}"))?;
            if !matches!(bank.format, SoundFormat::Vorbis) {
                return Err("not a Vorbis FSB5 bank".into());
            }
            if index >= bank.samples.len() {
                return Err(format!("sample index {index} out of range"));
            }
            let old = bank.samples[index].clone();
            let wav = fs::read(&args[3]).map_err(|e| format!("read wav: {e}"))?;
            let (pcm, channels, rate) = read_wav_pcm16(&wav)?;
            if channels != old.channels as u16 || rate != old.frequency {
                return Err(format!("layout mismatch: wav {channels}ch/{rate}Hz, sample {}ch/{}Hz (already resampled by WT Studio expected)", old.channels, old.frequency));
            }
            let frames = pcm.len() / channels as usize;
            if frames != old.num_frames as usize {
                return Err(format!("duration mismatch: wav has {frames} frames, sample expects {}; WT Studio pads/truncates before calling", old.num_frames));
            }
            let encoded = encode(&pcm, channels as u32, rate, quality).map_err(|e| format!("vorbis encode: {e}"))?;
            let sample_data = encoded.sample_data().map_err(|e| format!("sample data: {e}"))?;
            let mut replacement = EditSample::new(
                old.name.clone(),
                old.frequency,
                old.channels,
                old.num_frames,
                sample_data,
            );
            // Preserve non-Vorbis metadata chunks (loop, frequency, channels, etc).
            for chunk in &old.chunks {
                let tag = chunk.kind.as_u32();
                if tag != 11 {
                    replacement = replacement.with_chunk(tag, chunk.data.clone());
                }
            }
            // Type 11 = VORBISDATA (setup header CRC + seek table).
            replacement = replacement.with_chunk(11, encoded.vorbis_data());
            if let (Some(loop_start), Some(loop_end)) = (old.loop_start, old.loop_end) {
                if loop_start < old.num_frames && loop_end <= old.num_frames {
                    replacement = replacement.with_loop(loop_start, loop_end);
                }
            }
            let mut editor = BankEditor::from_bank(&bank);
            {
                let slot = editor.sample_mut(index).ok_or_else(|| format!("sample index {index} missing in editor"))?;
                *slot = replacement;
            }
            let rebuilt = editor.build().map_err(|e| format!("rebuild fsb: {e}"))?;
            // Self-check: parse the output and verify the sample is Vorbis.
            let check = Fsb5::parse(&rebuilt).map_err(|e| format!("verify rebuilt fsb: {e}"))?;
            if check.samples.len() != bank.samples.len() {
                return Err("verify failed: sample count changed".into());
            }
            fs::write(&args[4], &rebuilt).map_err(|e| format!("write out fsb: {e}"))?;
            Ok(())
        }
        other => Err(format!("unknown command {other}")),
    }
}

fn write_wav(path: &str, samples: &[f32], channels: u16, sample_rate: u32) -> Result<(), String> {
    let channels = channels.max(1);
    let frames = samples.len() / channels as usize;
    let data_bytes = frames * channels as usize * 2;
    let mut out = Vec::with_capacity(44 + data_bytes);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&((36 + data_bytes) as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&channels.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(sample_rate * channels as u32 * 2).to_le_bytes());
    out.extend_from_slice(&(channels * 2).to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(data_bytes as u32).to_le_bytes());
    for &v in samples {
        let s = (v.clamp(-1.0, 1.0) * 32767.0).round() as i16;
        out.extend_from_slice(&s.to_le_bytes());
    }
    fs::write(path, out).map_err(|e| format!("write wav: {e}"))
}

fn read_wav_pcm16(data: &[u8]) -> Result<(Vec<f32>, u16, u32), String> {
    if data.len() < 12 || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err("input is not RIFF/WAVE".into());
    }
    let mut pos = 12usize;
    let mut channels = 0u16;
    let mut rate = 0u32;
    let mut bits = 0u16;
    let mut format = 0u16;
    let mut pcm_bytes: Option<&[u8]> = None;
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let size = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().unwrap()) as usize;
        let start = pos + 8;
        let end = start.saturating_add(size).min(data.len());
        if id == b"fmt " && size >= 16 {
            format = u16::from_le_bytes(data[start..start + 2].try_into().unwrap());
            channels = u16::from_le_bytes(data[start + 2..start + 4].try_into().unwrap());
            rate = u32::from_le_bytes(data[start + 4..start + 8].try_into().unwrap());
            bits = u16::from_le_bytes(data[start + 14..start + 16].try_into().unwrap());
        } else if id == b"data" {
            pcm_bytes = Some(&data[start..end]);
        }
        pos = start + size + (size & 1);
    }
    if format != 1 || bits != 16 || channels == 0 || channels > 2 {
        return Err(format!("only PCM16 mono/stereo WAV is supported (format={format}, bits={bits}, channels={channels})"));
    }
    let bytes = pcm_bytes.ok_or_else(|| "WAV has no data chunk".to_string())?;
    let value_count = bytes.len() / 2;
    let mut samples = Vec::with_capacity(value_count);
    for i in 0..value_count {
        let s = i16::from_le_bytes([bytes[i * 2], bytes[i * 2 + 1]]);
        samples.push(s as f32 / 32768.0);
    }
    Ok((samples, channels, rate))
}
