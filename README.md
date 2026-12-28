# WT Studio

**语言：** 简体中文 · [English](README.en.md)

> GitHub: https://github.com/GT730/wt-studio · [下载 v2.3.0](https://github.com/GT730/wt-studio/releases/tag/v2.3.0)

**War Thunder 本地文本、配置与音效工作台** —— 离线运行，不需要 Node/Python。

## 核心亮点

### 单位名称，全距离完整显示

War Thunder 的单位名称有 `_shop` / `_0` / `_1` / `_2` / `_3` 多个变体——菜单、商店、远近距离显示常常各叫各的。WT Studio 的 **「全距离完整」** 规则把它们一次统一成完整名称：**4,091 个载具组**直接套用「空中 · 全距离完整 / 陆海空 · 全距离完整 / 只补空白」快速规则，逐车覆盖、实时预览、Ctrl+Z 撤销。导出的语言文件仍是干净的 CSV，不再有旧版满屏的 `TEXT_TOO_LONG` 警告。

### 自定义音效，真正逐样本编辑

不用打开 FMOD Studio，也不是整包替换。WT Studio 把原版音效 bank 变成可编辑素材：**Vorbis、FADPCM（单/立体声）、PCM16** 样本都能逐样本解码、试听、重编码。内置 DAW 式时间线——裁剪、拼接、淡入淡出、增益、滤波、反转、替换音频；还支持整 bank 导入、音效包 ZIP 导入导出，并自动补齐 **47 个必需 bank** 的完整覆盖层。**先改本地草稿，确认后才写回 `sound/mod/WTStudio`**；自动备份、随时还原。MPEG / OPUS 样本仍只读（可整 bank 替换）。

### 更多好用功能

- **文本工作台**：全量 56 成员逐字节安全编辑、21 种语言 Inspector、忽略零宽字符的搜索、校验/预览/撤销
- **config.blk 中文可视化编辑**：114 个字段中文说明、布尔 / 下拉 / 滑块与源码模式
- **浅色 / 深色主题** · **全离线运行** · **本地草稿 + 自动备份**

## 界面预览

| 文本工作台 | 配置编辑器 |
| --- | --- |
| ![文本工作台](docs/screenshots/03-units-table.png) | ![配置编辑器](docs/screenshots/22-config-editor.png) |

| 音效工作台 | Vorbis 样本编辑 |
| --- | --- |
| ![音效工作台](docs/screenshots/23-sound-workbench.png) | ![Vorbis 样本编辑](docs/screenshots/34-vorbis-ui.png) |

![欢迎页](docs/screenshots/01-welcome.png)

## 直接运行

- `release\WT Studio-2.3.0-portable.exe`：便携版，双击即用。
- `release\WT Studio-2.3.0-Setup.exe`：用户级 NSIS 安装版（不需要管理员权限，带卸载与快捷方式）。
- `release\win-unpacked\WT Studio.exe`：打包后的解包版，可直接运行，也是打包问题的回退方式。
- 若首次启动未签名 EXE 遇到 Windows SmartScreen，请选择“仍要运行”。

## 两个工作台

### 1. 文本工作台（原 WT Lang Studio）

欢迎页“打开 lang 文件夹 / 打开 lang ZIP”；也可把 ZIP 或文件夹拖入窗口。

- 全量 56 个成员：`units.csv`、53 个其他 CSV、`localization.blk`、`units.csv.backup_*`。CSV 状态机保留原始引号、跨行、CRLF/LF；只改目标字段，零编辑导出 56 个成员逐字节一致。
- `units.csv` 载具组视图：4,091 个多变体组并排显示 `_shop/_0/_1/_2/_3`；另有 509 个无后缀对象可标注。
- 标注：空/陆/海/其他文本、收藏 ★、标签、备注、批量类别/加星、筛选、恢复初始。
- 内置空军基准 1,671 条（`air_v1`，含 7 条待定确认项）；F-105D killstreak 候选由 WPCost 自动标为空军。
- 规则中心（2.1.0 简化）：左侧“新建”从空白规则开始（默认仅空军、`_0 → _1/_2`、全覆盖），非内置规则在列表右侧有删除按钮；“复制当前规则”保留当前草稿另存。内置方案只是模板，不能删除。
- 规则中心提供 3 个可读的“快速套用”：空中·全距离完整 / 陆海空·全距离完整 / 只补空白；页面实时显示“当前规则会做什么”的中文总结。来源/目标后缀带解释（`_0` 完整名称、`_shop` 商店/菜单名、`_1/_2` 距离变体等），回退来源、按类别覆盖、逐车覆盖折叠在“高级”里，普通使用无需展开。
- 识别并统一：预览、回退/缺失/大小写提示、应用、Ctrl+Z 撤销、Ctrl+Y 重做。
- 双击/F2 编辑单元格，Inspector 可编辑 21 种语言；搜索、校验、`localization.blk` 高级源码编辑。搜索基于解析后的文本并忽略零宽分隔符：游戏原文的“开​始​游​戏”可以直接输入“开始游戏”搜到。
- 黄金对拍：默认半改 profile 与原版组合 = 半改 SHA `d41e7513…bd8f415`；全载具统一 = 全改 SHA `b4b3716b…a5bf0`。
- 实际游戏生成的 55 文件 lang 快照（54 CSV）可直接打开：0 错误/0 警告；应用“旧半改（默认）”后仍为 0 错误/0 警告。旧版会对每个变长的 `_1/_2` 字段报 8,015 条 TEXT_TOO_LONG 警告，2.0.1 已移除这个噪声（“全距离完整”本来就会比短名称长）。

### 2. 游戏接入 / 配置 / 音效工作台（v2 新增）

欢迎页“游戏接入 / Mod 开关”或文本工作台顶栏的设置图标进入。

**游戏根目录**：选择包含 `config.blk` 的 War Thunder 根目录（如 `…\steamapps\common\War Thunder`），不需要选择 lang 或 sound 子目录。

- 首次运行会自动探测 `WT_GAME_DIR`、常见盘符目录、`%LOCALAPPDATA%\WarThunder` 和 Steam `libraryfolders.vdf`；探测到后写入 `game-settings.json`。
- 选择过一次后永久记住；从游戏接入页进入的文本工作台在“导出 → 部署到游戏 lang 目录”时直接写入 `<根目录>\lang`，不会再弹出选择文件夹对话框。从欢迎页单独打开 `lang` 文件夹时也会反推其父目录为游戏根目录。

#### 一键自定义文本 / 自定义音效

- 自定义文本写 `debug.testLocalization:b=yes`；关闭写 `no`（保留键）。
- 自定义音效写 `sound.enable_mod:b=yes`；关闭写 `no`。
- 若 config.blk 缺 `debug{}` / `sound{}` 块，会自动补上；原文件没有该键时插入，已有则只替换值。每次写前备份 `config.blk`；只改变目标字段，保留 CRLF/LF、BOM、缩进与其余行。
- 原版游戏在启用文本开关后需要启动一次游戏，游戏才会生成 `lang/` 文件夹。页面会显示“待生成”，刷新检测到 `lang/` 后才启用“打开文本工作台”。
- 改动前请退出游戏与启动器；游戏运行时启动器也可能写回配置。
- 备份位于 `%APPDATA%\WT Studio\backups\<根目录短哈希>\<时间戳>`。

#### config.blk 配置编辑器

- 2.1.0 重新设计的“简洁视图”：10 个分组卡片（调试、画面、图形、渲染、声音……）带中文名、说明与图标；已收录原版 config.blk 全部 114 个字段的中文译名和简短解释。
- 每种参数用合适的控件：布尔值是可点击的 yes/no 开关，画质/显示模式/扬声器模式等是下拉框，分辨率/数字输入带单位；字段下面显示中文说明与原始 key。
- 顶部统计卡显示属性总数、已修改数量、需谨慎字段数、说明覆盖数；支持按名称/译名/解释搜索，按“全部 / 已修改 / 需谨慎 / 未收录说明”筛选，展开/收起全部。
- 每个字段显示“已修改”标记；`use_eac`、`hangarBlk` 等标为“需谨慎”。源码模式：直接编辑完整 config.blk，可添加/删除任意键；保存前解析并校验，有语法错误时禁止保存。
- 只改你编辑的值的 span；注释、空行、顺序不动。新增字段/游戏更新后的未知字段会回退显示原始 key，仍可在源码模式编辑。

#### 音效工作台（全部音效 + 完整覆盖层）

**先搞清实际生效逻辑（2026 版客户端）**：游戏原版音效在 `<根目录>\sound\*.bank` 顶层，`enable_mod:b=yes` 后新版游戏才会读取 `sound/mod/<Mod 名称>/` 这个子文件夹作为 Mod，并且要求该子文件夹包含全部 47 个必需 bank（`masterbank*`、`aircraft_*`、`tanks_*`、`ships_*` 的 bank 与 `.assets.bank` 成对）；缺一个银行游戏就静默停用整个 Mod。只放 4 个散文件在 `sound/mod/` 的旧做法在新版客户端里可能完全无声效变化。参考：[rebank Sound Modding Guide](https://github.com/fuckula/rebank)、[Gaijin Sound modifications Wiki](https://wiki.warthunder.com/Sound_modifications)、[2.57.0.32 更新公告](https://store.steampowered.com/news/app/236390/view/705524237917489650)。

WT Studio 的对应行为：

- **音效库 = 全部音效**：左侧列出 `sound/*.bank` 的全部原版银行（样例 283 个）以及 `sound/mod` 里的覆盖项；原版和 Mod 都可以选择、扫描样本、试听和编辑。读取/编辑优先级：`sound/mod/WTStudio` > 旧 `sound/mod/*.bank` > 其他 mod 子文件夹 > 原版 `sound/`。
- **2.3.0 音效分类标注**：每个 bank 带中文分类标签，并可按分类筛选：乘员组语音（`_crew_dialogs_*` / `crew_dialogs_*`）、对话与无线电（`*dialogs*`）、飞机音效、地面载具、舰船音效、步兵音效、主混音/总线、活动与特殊、其他。
- **成对 bank 与默认视图**：游戏的声音通常是 `<name>.bank`（事件/元数据，常见只有 494 字节）+ `<name>.assets.bank`（真正的 FSB5 音频）。2.1.0 默认只列出音频 bank（`*.assets.bank` 和没有配对的完整 bank），隐藏事件/元数据文件；点开旧的元数据 `.bank` 也会自动跳到同名 `.assets.bank`。可在左侧切到“全部”查看所有文件，并用搜索过滤。
- **写回进入完整覆盖层**：第一次保存样本时自动创建 `sound/mod/WTStudio/`：47 个必需 bank 用 NTFS 硬链接补齐（不复制约 900 MB；原版 `sound/*.bank` 保持原样），旧的 `sound/mod/*.bank` 会合并进覆盖层；只覆盖你真正编辑的那一个 bank，并自动开启 `sound.enable_mod:b=yes`。之后写回也都保存到 `WTStudio/`。
- **整 bank 替换/导入**：同样写入 `WTStudio/<同名>.bank`，并自动开启 `sound.enable_mod`。支持 `sound.zip`（只从中央目录提取 `sound/mod` 或根 sound bank，不解压全部 2.8GB）、文件夹或单个 `.bank`。事件 bank（如 `masterbank.bank`）只能整 bank 替换；MPEG/OPUS 样本只读，可整 bank 替换。
- **样本级编辑**：扫描 bank 中的 FSB5 实例与样本。样例 `masterbank.assets.bank`（mode 16 FADPCM，10 个 `radio_click_*` 单声道样本；11,025 Hz）可直接编辑。
- **FSB5 自动选择可编辑段**：多数 `.assets.bank` 含两个 FSB5，例如 `aircraft_gui` 是 #1 Vorbis 354 样本 + #2 FADPCM 54 样本；选 bank 后自动跳到第一个有可编辑样本的 FSB5/样本。FSB5 标签显示各段可编辑数量。
  - **2.1.0 支持 FADPCM 立体声**：按 FSB5 的 0x8c 字节块交错（L/R 帧交替）解码与重编码，实测 `aircraft_common.assets.bank` 88 个 FADPCM 样本（含立体声 `cockpit_rattle_light-*`）变为可编辑。另支持 FADPCM 单声道、PCM16 单声道/立体声。
  - **深入编辑工具**：增益 dB、归一化峰值、淡入/淡出、裁剪首尾（保持原长度并补静音）、静音、反转、低切/高切一阶滤波（按声道处理）；修改前可试听原版与编辑后；A/B 波形对比；可导出当前样本 WAV。
  - **替换音频**：WAV/MP3/OGG/FLAC 等由 Chromium 解码并重采样到原采样率/声道（单声道/立体声均支持），转 PCM16；时长不能超过原样本，短则补静音。写回前会备份目标 bank。
- FADPCM/PCM16 只改目标样本槽（in-place FSB5 slot）；FSB5 头、名称表、其他样本、FEV 事件 bank 与 bank 总长度全部不动。写后自动重新解析样本。
- **2.3.0 Vorbis 样本也可逐样本编辑**：工程内置开源 Rust helper（`resources/fsb5-vorbis/wtstudio-fsb5-vorbis.exe`，基于 GPL-3.0 RaMOD，源码在 `native/fsb5-vorbis-helper/`）：解出 Vorbis 到 PCM 给时间线；写回时把新 PCM 编成 Vorbis、重建该 FSB5（保留名称/采样数/循环等其它元数据），再把新 FSB5 嵌回外层 `SND ` 块并更新 RIFF/SND 长度。`_crew_dialogs_common_*`、`_crew_dialogs_ground_*`、`_crew_dialogs_naval_*`、`dialogs_*`、`infantry_voices` 等语音 bank 现在全部可编辑。MPEG/OPUS 仍只读。
- **音效包工作流**：`导出音效包 ZIP` 只打包当前 `sound/mod/WTStudio` 中与原版不同的 bank（附 `wtstudio-soundpack.json`）；`导入音效包 ZIP` 会把包里的 bank 合并进 `WTStudio` 覆盖层并自动补齐 47 个必需 bank。把别人发布的音效包导入 → 在左侧选中 `.assets.bank` 编辑 → 再导出音效包，即是在编辑音效包。`导出当前 bank` 可导出当前生效版本（原版或覆盖版）用于外部编辑/分享；`替换单个 bank` 可导入 FMOD Studio 或别人重编的整 bank。
- **2.2.0 本地草稿（copy-out）模式**：在左侧打开/选择任一 bank 时，WT Studio 先把该 bank 复制到 `%APPDATA%\WT Studio\audio-workspace\<根目录短哈希>\banks`，之后的样本编辑只改这份本地副本，游戏目录完全不动。顶部草稿条显示已复制/已修改数量；确认后点“应用到游戏”才写入 `sound/mod/WTStudio` 完整覆盖层并开启 `sound.enable_mod`；点“放弃草稿”丢弃副本。导出音效包会先把草稿应用到游戏再导出。
- **2.2.0 高级时间线剪辑/拼接**：选中可编辑样本后编辑器是 DAW 风格时间线。
  - 时间线上可放多个片段：原样本整段/副本、导入的 WAV/MP3/OGG/FLAC 等音频（自动重采样到原采样率与声道）。
  - 每段可设裁剪头/尾（ms）、增益 dB、淡入/淡出、尾部间隔（ms）、反转、静音；可复制、前移/后移、删除。
  - 点击时间线定位播放头，“在播放头拆分”把片段剪成两段，再裁剪/重排实现剪切、拼接、串接。
  - 整段后期：归一化峰值、整段静音、低切/高切一阶滤波。
  - 时间线可视化成带时间刻度和播放头的彩色波形片段；可试听原版/成品、导出当前时间线 WAV。
  - FSB5 原位写回保持原样本 sampleCount：时间线总长超过原样本上限时会明确提示并在写入时截断；不足自动补静音。若需要任意更长长度，需在外部 FMOD Studio 重编整 bank 后“替换 bank”。
  - 2.2.0 同时移除了音效页顶部的长说明条、底部长脚注和重复解释，只保留工作台本身与一行草稿状态。
- 备份在 `%APPDATA%\WT Studio\backups\<根目录短哈希>\<时间戳>`；写回前请退出游戏并做好外部备份。如游戏内声音设置还有“自定义音效/Mod”开关也请一并打开。

## 数据位置与迁移

- 新数据目录：`%APPDATA%\WT Studio`（可用环境变量 `WT_LANG_STUDIO_USER_DATA` 覆盖；不可写时退回 `%TEMP%\WT Studio`）。
- 从旧版 `%APPDATA%\WT Lang Studio` 首次启动自动复制旧工程、标注、规则与设置（新目录不存在时）。
- 文本工作区仍在 `projects\<p-id>`：`originals/`、`work/`、`annotations.json`、`profiles.json`。
- 游戏根目录路径保存在 `game-settings.json`。

## 已知边界

- FMOD bank 不是 wav/mp3；本工具**不编辑 FEV 事件图/参数/路由**，不新增/删除样本槽，不改变样本数量与时长。
- FADPCM 单声道/立体声、PCM16 与 Vorbis 样本可在 WT Studio 内逐样本编辑；MPEG/OPUS 仍只读，只能通过整 bank 替换更新。
- `content\warthunder.blk`、二进制缓存、`.vromfs.bin` 不属于 BLK 编辑器/音效编辑器范围。
- 游戏版本更新可能使旧 sound/mod bank 与根 sound bank 不匹配；写回前请备份并进游戏验证。

## 测试与构建

> 公开仓库不包含从 War Thunder 提取的文本/音频测试夹具（约 57 MB）。对应的数据驱动测试已从公开版移除；仓库内测试只使用小型 `config.blk` 夹具与合成数据。

环境：Node.js 22.12+（本机验证 Node 24.22.3），npm 10+。首次 `npm install` 需要 registry；运行 EXE 不需要网络。

```powershell
$env:PATH = '<node24>\bin;' + $env:PATH
npm ci
npm run typecheck
npm test
npm run build
npx electron-builder --win portable
makensis build/installer.nsi
```

若当前终端带 `ELECTRON_RUN_AS_NODE=1`（某些 IDE/agent 宿主会设置），运行 Electron 或打包前请移除：

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
```

- `npm test`：本仓库保留了无需游戏原版数据即可运行的 BLK CST / config `blk-schema` / 音效分类三组测试。依赖游戏原版 lang 文本快照（`tests/fixtures/lang_actual`）或音频 bank（`tests/fixtures/sound_mod`）的内部测试与数据不随公开仓库分发。
- `scripts\ui-*.mjs` 是原开发环境的 Playwright E2E 脚本；运行前需要自备游戏原版数据，文本 ZIP 可用环境变量 `WT_STUDIO_LANG_ZIP` 指定。
- `scripts\ui-e2e.mjs` / `ui-extra.mjs`：原文本工作台 E2E。
- `scripts\ui-game-e2e.mjs`：游戏接入（选根目录、两个开关、lang 检测）、config 新版编辑器（中文标签/搜索/保存）、音效样本编辑 E2E。
- `scripts\ui-fix-e2e.mjs`：游戏根目录自探测、记忆 lang 目录后直接部署、实际 lang 快照识别并统一（0 错误/0 警告）E2E。
- `scripts\ui-packaged.mjs`：打包解包版启动检查。

## 验证关键数据

- 原始 `units.csv` SHA-256：`cbef72bd4b58fb85701051c95eb094aeac9f1875cb94a072e83ca1c0494dfc0f`
- 原始 + 默认半改：`d41e7513705eabd756191b4f1a816d70d529773f7954aa3c93457b0f2bd8f415`
- 原始 + 全载具统一：`b4b3716b1e470748c7cc2385798cf91cd2f6dab928c6a6d48c65fd4ab09a5bf0`
- 样本原始 `config.blk`（2,748 B，UTF-8 无 BOM，CRLF）：`cd25aefedde47cb25d8b39dbd2c0ec7dc82182288d55c3db8aaaa7de1d604174`

## 源码结构

- `src/core/blk-cst.ts`：BLK 具体语法解析、span 值替换、`setBlkProperty`、开关插入/回写。
- `src/core/blk-schema.ts`：config.blk 分组/字段中文译名、说明、选项与需谨慎标记。
- `src/core/sound/`：`fsb5.ts`（FSB5 解析/扫描/解码/编码/槽位替换）、`fadpcm.ts`（FADPCM 单声道/立体声编解码）。
- `src/core/sound-categories.ts`：音效 bank 中文分类（乘员组语音、对话与无线电、飞机、地面、舰船、步兵等）。
- `src/main/game-service.ts`：游戏根目录、状态检测、配置/音效写回、草稿工作区、备份、ZIP 导入。
- `src/main/vorbis-helper.ts` + `native/fsb5-vorbis-helper/`：Vorbis 解/编与 FSB5/外层 FEV `SND ` 重嵌（RaMOD，GPL-3.0，许可证见 `resources/fsb5-vorbis/`）。
- `src/main/zip-slim.ts`：2.8GB ZIP 的中央目录定向读取。
- `src/renderer/src/GameHub.tsx`：游戏接入、config.blk 编辑器、音效工作台。


## 许可证

主项目源码（`src/`、`scripts/`、`resources/` 等，除下述 helper 外）以 [MIT License](LICENSE) 发布。

`native/fsb5-vorbis-helper/` 及其随应用分发的 `resources/fsb5-vorbis/wtstudio-fsb5-vorbis.exe` 依赖 GPL-3.0-or-later 的 RaMOD，按 GPL-3.0-or-later 发布；许可证和声明见 `native/fsb5-vorbis-helper/LICENSE` 与 `resources/fsb5-vorbis/`。其他第三方依赖按各自许可证分发。

本项目为非官方社区工具，与 Gaijin Entertainment / War Thunder 官方无关。
