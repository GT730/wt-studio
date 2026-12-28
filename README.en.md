# WT Studio

**Languages:** [简体中文](README.md) · English

> GitHub: https://github.com/GT730/wt-studio · [Download v2.3.0](https://github.com/GT730/wt-studio/releases/tag/v2.3.0)

**An offline War Thunder workbench for language files, `config.blk` and sound banks** — no Node.js or Python required.

## Highlights

### Full unit names at every distance

War Thunder stores unit names in several variants: `_shop`, `_0`, `_1`, `_2` and `_3` — so the menu, shop and different ranges often show different names. WT Studio's **“full at all ranges”** rule unifies them into one complete name. **4,091 vehicle groups** can be covered with one of three readable presets — **Air · full at all ranges**, **Ground/Naval/Air · full at all ranges**, or **fill blanks only** — with per-vehicle overrides, live preview and Ctrl+Z undo. The exported CSV stays valid, with none of the old flood of `TEXT_TOO_LONG` warnings.

### Custom sound editing — truly sample by sample

You don't need FMOD Studio, and it is not whole-bank replacement. WT Studio opens the game's original sound banks as editable material: **Vorbis, FADPCM (mono/stereo) and PCM16** samples can all be decoded, auditioned and re-encoded individually. The built-in DAW-style timeline supports trimming, splicing, fades, gain, filters, reverse and audio replacement; you can also import a whole bank, import/export sound-pack ZIPs, and WT Studio automatically builds the complete **47-required-bank** overlay. **Edits go to a local draft first; nothing reaches `sound/mod/WTStudio` until you apply it.** Automatic backups and one-click restore are included. MPEG/OPUS samples remain read-only (whole-bank replacement is supported).

### More good stuff

- **Text workbench:** byte-safe editing across all 56 members, a 21-language inspector, zero-width-aware search, validation, preview and undo
- **Chinese visual editor for `config.blk`:** 114 fields explained, booleans / dropdowns / sliders and a raw source mode
- **Light / dark themes** · **fully offline** · **local drafts + automatic backups**

## Screenshots

| Text workbench | Config editor |
| --- | --- |
| ![Text workbench](docs/screenshots/03-units-table.png) | ![Config editor](docs/screenshots/22-config-editor.png) |

| Sound workbench | Vorbis sample editing |
| --- | --- |
| ![Sound workbench](docs/screenshots/23-sound-workbench.png) | ![Vorbis sample editing](docs/screenshots/34-vorbis-ui.png) |

![Welcome screen](docs/screenshots/01-welcome.png)

## Run

- **Portable:** [WT.Studio-2.3.0-portable.exe](https://github.com/GT730/wt-studio/releases/download/v2.3.0/WT.Studio-2.3.0-portable.exe) — double-click, no installation.
- **Installer:** [WT.Studio-2.3.0-Setup.exe](https://github.com/GT730/wt-studio/releases/download/v2.3.0/WT.Studio-2.3.0-Setup.exe) — per-user NSIS installer (no admin required, with uninstall and shortcuts).
- `release\win-unpacked\WT Studio.exe` is the unpacked build and also a fallback path.
- The EXE is unsigned; on first start choose “Run anyway” if SmartScreen warns.
- SHA-256 checksums: [WT-Studio-2.3.0-SHA256SUMS.txt](https://github.com/GT730/wt-studio/releases/download/v2.3.0/WT-Studio-2.3.0-SHA256SUMS.txt).

## The two workbenches

### 1. Text workbench (formerly WT Lang Studio)

Open a `lang` folder or ZIP from the welcome screen, or drag the ZIP/folder into the window.

- **All 56 members**: `units.csv`, 53 other CSV files, `localization.blk` and `units.csv.backup_*`. The CSV state machine preserves original quoting, embedded newlines, CRLF/LF; only the targeted field is changed and an unchanged export is byte-for-byte identical across all 56 members.
- **Vehicle group view**: 4,091 multi-variant groups show `_shop/_0/_1/_2/_3` side by side; 509 suffixless objects can be annotated separately.
- **Annotations**: empty/land/sea/other, favourites ★, tags, notes, bulk category/star, filters and reset to initial.
- **Rules**: start from a blank rule, copy the current draft, apply three readable quick presets; real-time Chinese summary; source/target suffixes explained; fallback sources, category overrides and per-vehicle overrides under Advanced.
- **Preview & safety**: diff preview before applying, fallback/missing/case hints, Ctrl+Z / Ctrl+Y undo/redo, validation and `localization.blk` advanced source editing.
- **21-language inspector**: edit cells with F2/double-click; search ignores zero-width separators (searching `开始游戏` finds the game's zero-width-spaced original).
- **Golden checks**: verified byte hashes for the default half and full-unify profiles against real game-generated 55-file language snapshots.

### 2. Game integration / config / sound workbench

**Game root:** choose the War Thunder folder containing `config.blk` (e.g. `…\steamapps\common\War Thunder`). You do not need to pick the `lang` or `sound` subfolder.

- Auto-detects `WT_GAME_DIR`, common drive locations, `%LOCALAPPDATA%\WarThunder` and Steam's `libraryfolders.vdf`; remembers the selection in `game-settings.json`.
- After a root is chosen, “deploy to game lang folder” writes directly into `<root>\lang`.

**Custom text / sound switches**

- Custom text writes `debug.testLocalization:b=yes` (off = `no`).
- Custom sound writes `sound.enable_mod:b=yes` (off = `no`).
- Missing `debug{}` / `sound{}` blocks are created; only the target value is changed, preserving comments, formatting and newlines. A `config.blk` backup is made before every write.
- Exit the game and launcher before changing files; the game may write settings back on exit.

**`config.blk` visual editor**

- Redesigned simple view in 2.1.0: 10 grouped cards with Chinese names, descriptions and icons; all 114 fields from the shipped `config.blk` have Chinese labels and explanations.
- Booleans are yes/no switches, quality / display / speaker modes are dropdowns, numbers have units; each field shows its raw key.
- Stats, search, filters (all / modified / careful / undocumented), expand/collapse all; `use_eac`, `hangarBlk` etc. are marked “careful”.
- Source mode edits the whole `config.blk` and validates before saving. Only the spans you edit are changed; comments, blank lines, order and unknown future fields are preserved.

**Sound workbench**

- **All sounds**: lists every original bank (283 in the sample) plus mod overrides; priority `sound/mod/WTStudio` > old `sound/mod/*.bank` > other mod folders > original `sound/`.
- **Chinese categories**: crew voices, dialogue & radio, aircraft, ground vehicles, ships, infantry, mix/bus, events & special, other — with category filtering.
- **Paired banks**: WT Studio defaults to audio banks (`*.assets.bank`); selecting a metadata bank jumps to its matching audio bank. Use “All” to see every file.
- **Full overlay on write-back**: the first save creates `sound/mod/WTStudio/` and completes the 47 required banks using NTFS hard links (about 900 MB not copied); old `sound/mod/*.bank` files are merged into the overlay, and only the bank you edited is replaced. `sound.enable_mod:b=yes` is switched on automatically.
- **Sample-level editing**: Vorbis, FADPCM mono/stereo and PCM16 can be decoded and re-encoded per sample. FADPCM/PCM16 edits only the target FSB5 slot; Vorbis edits rebuild the FSB5 and re-embed it in the outer FEV `SND ` chunk, preserving names, sample counts, loop metadata and other samples. MPEG/OPUS stay read-only.
- **DAW timeline**: place source fragments or imported WAV/MP3/OGG/FLAC clips, trim, gain, fades, gap, reverse, mute, split at playhead, duplicate/move/delete, normalize, low/high-pass; A/B and waveform previews, export a WAV.
- **Whole-bank or sound-pack workflow**: import a folder, a single `.bank`, or a sound pack ZIP (reads ZIP central directory without unpacking the whole ~2.8 GB `sound.zip`); export packs containing only banks differing from the original, plus `wtstudio-soundpack.json`.
- **Local draft mode (2.2.0)**: selecting a bank copies it to `%APPDATA%\WT Studio\audio-workspace\<root-hash>\banks\`; edits never touch the game until “Apply to game”. “Discard draft” throws the local copy away.
- **Backup location**: `%APPDATA%\WT Studio\backups\<root-hash>\<timestamp>\`.

## Data locations

- App data: `%APPDATA%\WT Studio\` (override with `WT_LANG_STUDIO_USER_DATA`; falls back to `%TEMP%\WT Studio` if not writable).
- Old `%APPDATA%\WT Lang Studio\` projects, annotations, rules and settings are copied automatically on first launch if the new folder does not exist.
- Text projects: `projects\<p-id>\`: `originals/`, `work/`, `annotations.json`, `profiles.json`.

## Known limits

- FMOD banks are not WAV/MP3; WT Studio **does not edit the FEV event graph**, add/remove sample slots or change sample count/duration.
- MPEG/OPUS samples are read-only; use whole-bank replacement for those.
- `content\warthunder.blk`, binary cache files and `.vromfs.bin` are outside the scope of the BLK/sound editors.
- Game updates can make old `sound/mod` banks and root sound banks mismatch — back up and verify in game after writing.
- Game-derived test fixtures are not included in this public repository.

## Test and build

Requires Node.js 22.12+ (tested on Node 24.22.3) and npm 10+. `npm install` needs the registry; running the EXE needs no network.

```powershell
npm ci
npm run typecheck
npm test
npm run build
npx electron-builder --win portable
makensis build/installer.nsi
```

Remove `ELECTRON_RUN_AS_NODE` if your terminal sets it:

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
```

- `npm test`: this public repository keeps three test groups that run without game data — BLK CST, `config.blk` friendly schema, and sound-bank categories. Internal tests that depended on game snapshots or audio banks were removed, along with data derived from the game.
- `scripts\ui-*.mjs` are the original Playwright E2E scripts. They need your own game data; set `WT_STUDIO_LANG_ZIP` to your language ZIP path. Game-derived fixtures are not in this repository.

## Source layout

- `src/core/blk-cst.ts`: BLK concrete-syntax parser, span value replacement, `setBlkProperty`, switch insertion/write-back.
- `src/core/blk-schema.ts`: config.blk groups, Chinese field labels, descriptions, options and caution flags.
- `src/core/sound/`: `fsb5.ts` (FSB5 parse/scan/decode/encode/slot replacement) and `fadpcm.ts` (FADPCM mono/stereo codecs).
- `src/core/sound-categories.ts`: Chinese sound-bank categories.
- `src/main/game-service.ts`: game root, status checks, config/sound write-back, draft workspace, backups and ZIP import.
- `src/main/vorbis-helper.ts` + `native/fsb5-vorbis-helper/`: Vorbis decode/encode and FSB5/outer FEV `SND ` re-embedding (RaMOD, GPL-3.0; see `resources/fsb5-vorbis/`).
- `src/renderer/src/GameHub.tsx`: game integration, config.blk editor and sound workbench.

## License

The main project source (except the helper below) is [MIT](LICENSE). The `native/fsb5-vorbis-helper/` source and the bundled `resources/fsb5-vorbis/wtstudio-fsb5-vorbis.exe` depend on GPL-3.0-or-later RaMOD and are licensed under GPL-3.0-or-later; see `native/fsb5-vorbis-helper/LICENSE` and `resources/fsb5-vorbis/`. Other third-party dependencies keep their own licenses.

This is an unofficial community tool and is not affiliated with Gaijin Entertainment or War Thunder.
