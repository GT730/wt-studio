# Third-party notices

## RaMOD / FSB5 Vorbis helper (GPL-3.0-or-later)

`native/fsb5-vorbis-helper/` builds `wtstudio-fsb5-vorbis.exe` using the open-source RaMOD crate:
<https://github.com/SimonTek27/RaMOD> (GPL-3.0-or-later). The helper is invoked as a separate process for FSB5 Vorbis decode/encode.

- Helper source: `native/fsb5-vorbis-helper/`
- Bundled helper binary: `resources/fsb5-vorbis/wtstudio-fsb5-vorbis.exe`
- License text: `native/fsb5-vorbis-helper/LICENSE`, `resources/fsb5-vorbis/LICENSE-RaMOD.txt`
- Notice: `resources/fsb5-vorbis/NOTICE.md`

The helper is licensed separately from the MIT-licensed main WT Studio source.

## Other dependencies

Electron, React, Vite, Vitest, Playwright, lucide-react and other npm dependencies are used under their respective licenses; see `package-lock.json` and each package's license. No War Thunder game data is included in this repository.
