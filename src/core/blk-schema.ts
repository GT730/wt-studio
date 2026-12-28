/**
 * Human-friendly names and short explanations for the config.blk fields that
 * War Thunder writes on a normal PC client. This is intentionally curated for
 * the common top-level blocks; unknown/new keys fall back to their raw name so
 * the editor never blocks on a game update.
 */
export type BlkFieldKind = 'bool' | 'enum' | 'number' | 'text' | 'resolution'

export interface BlkFieldMeta {
  label: string
  help: string
  kind?: BlkFieldKind
  options?: Array<{ value: string; label: string }>
  unit?: string
  step?: number
  min?: number
  max?: number
  risk?: boolean
}

export interface BlkBlockMeta {
  label: string
  help: string
  icon: string
}

export const BLK_BLOCKS: Record<string, BlkBlockMeta> = {
  debug: { label: '调试与诊断', help: '日志、截图格式、NVIDIA Highlights 等开发与排错开关，普通玩家通常不需要改。', icon: 'bug' },
  video: { label: '画面与显示', help: '分辨率、显示模式、垂直同步、DLSS/FSR/XeSS、抗锯齿和帧率上限。', icon: 'monitor' },
  graphics: { label: '图形质量', help: '阴影、纹理、特效、草地、体积雾、光追与全局光照等画质参数。', icon: 'sliders' },
  render: { label: '渲染特性', help: '阴影总开关、SSAO、SSR、自反射等渲染管线特性。', icon: 'sparkles' },
  directx: { label: 'DirectX', help: 'DirectX 渲染路径的 HDR 与最大抗锯齿设置。', icon: 'gpu' },
  gameplay: { label: '游戏玩法', help: 'VR 等玩法模式相关选项。', icon: 'gamepad' },
  sound: { label: '声音与音效', help: 'FMOD 音频后端、输出模式，以及自定义文本/音效 Mod 的加载开关。', icon: 'volume' },
  download: { label: '下载与 P2P', help: '启动器下载/上传限速、做种、DHT 与节点交换。', icon: 'download' },
  launcher: { label: '启动器', help: '开机启动、系统托盘、后台更新等启动器行为。', icon: 'rocket' },
  yunetwork: { label: '云网络线路', help: 'Gaijin 云网络/对战线路选择，通常保持 production。', icon: 'globe' }
}

export const BLK_FIELDS: Record<string, BlkFieldMeta> = {
  // top-level
  graphicsQuality: { label: '画质预设', help: '启动器使用的画质档位；custom 表示使用下面手动调整的参数。', kind: 'enum', options: [{ value: 'custom', label: '自定义' }, { value: 'low', label: '低' }, { value: 'medium', label: '中' }, { value: 'high', label: '高' }, { value: 'ultra', label: '极高' }] },
  use_eac: { label: '启用 EAC 反作弊', help: 'Easy Anti-Cheat；关闭可能影响联机匹配，工具只原样写回，不主动改这个值。', risk: true },
  use_release_candidate: { label: '使用候选版本', help: '让启动器使用 release candidate（候选/预发布）构建。' },
  releaseChannel: { label: '版本通道', help: '为空表示默认发布通道；可用于特定测试/预发布通道。' },
  rdseed: { label: '随机种子', help: '内部随机种子（生成/资源相关），正常不需要修改。' },
  language: { label: '游戏语言', help: '游戏/启动器界面语言，例如 Chinese、English。' },
  forcedLauncher: { label: '强制启动器模式', help: '启动/登录器的内部模式开关，通常保持默认。' },
  hangarBlk: { label: '机库配置', help: '高级机库/客户端配置指针；不属于本次文本或音效修改范围，请勿随意改。', risk: true },

  // debug
  testLocalization: { label: '自定义文本', help: '允许加载 lang/ 下的自定义文本；WT Studio 启用“自定义文本”会自动写入 yes。' },
  netLogerr: { label: '网络错误日志', help: '把网络错误记录进游戏日志，排错用。' },
  screenshotAsJpeg: { label: '截图保存为 JPEG', help: '游戏截图使用 JPEG 而不是 PNG，文件更小。' },
  screenshotHiRes: { label: '高分辨率截图', help: '截取更高分辨率的截图，会占用更多内存和磁盘。' },
  enableNvHighlights: { label: 'NVIDIA Highlights', help: '自动录制精彩时刻；auto 表示跟随驱动/游戏默认。', kind: 'enum', options: [{ value: 'auto', label: '自动' }, { value: 'yes', label: '开启' }, { value: 'no', label: '关闭' }] },

  // video
  fonts: { label: '界面字体', help: '界面字体方案；compact 表示紧凑字体。', kind: 'text' },
  latency: { label: '低延迟模式', help: '渲染队列/延迟模式（内部数值，通常保持默认）。' },
  vsync: { label: '垂直同步', help: '把帧率同步到显示器刷新率，减少画面撕裂。' },
  adaptive_vsync: { label: '自适应垂直同步', help: '掉帧时动态调整垂直同步，通常配合 vsync 使用。' },
  dlssSharpness: { label: 'DLSS 锐度', help: 'NVIDIA DLSS 输出画面的锐化强度。' },
  vrStreamerMode: { label: 'VR 串流模式', help: '为 VR 串流调整渲染负载/画面。' },
  resolution: { label: '分辨率', help: '游戏渲染分辨率，格式为 宽 x 高，例如 2560 x 1600。', kind: 'resolution' },
  temporalResolutionScale: { label: '时序分辨率比例', help: '动态分辨率/时序重建的缩放比，1 为原生。', kind: 'number', step: 0.05, min: 0.1, max: 1 },
  mode: { label: '显示模式', help: '全屏、窗口或窗口化全屏（无边窗口）。', kind: 'enum', options: [{ value: 'fullscreen', label: '全屏' }, { value: 'windowed', label: '窗口' }, { value: 'borderless', label: '无边框窗口' }] },
  windowed: { label: '窗口化', help: '是否以纯窗口方式运行（旧式兼容开关）。' },
  dlssQuality: { label: 'DLSS 质量', help: 'NVIDIA DLSS 质量档位；-1 通常表示自动/关闭。' },
  perfMetrics: { label: '性能指标', help: '在屏幕上显示 FPS、帧时间、延迟等性能信息。' },
  postfx_antialiasing: { label: '后处理抗锯齿', help: '后期抗锯齿模式，例如 low_taa（低开销 TAA）。' },
  compatibilityMode: { label: '兼容模式', help: '针对旧显卡/旧驱动降低部分效果的兼容开关。' },
  monitor: { label: '显示器', help: '使用哪一台显示器；auto 为自动。' },
  vreye: { label: 'VR 眼', help: 'VR 左右眼显示选择（left/right）。' },
  xessQuality: { label: 'Intel XeSS 质量', help: 'Intel XeSS 超分辨率质量档位；-1 通常为自动/关闭。' },
  alpha_to_coverage: { label: 'Alpha-to-Coverage', help: '用透明度覆盖率做抗锯齿，主要改善植被等边缘。' },
  antialiasing_mode: { label: '抗锯齿模式', help: '主抗锯齿方式，例如 taa、msaa、off。' },
  antialiasing_upscaling: { label: '抗锯齿上采样', help: 'TAA/抗锯齿的上采样方式；native 表示不额外上采样。' },
  antialiasing_fgc: { label: '抗锯齿 FGC', help: '抗锯齿相关的帧生成/覆盖内部参数；通常保持默认。' },
  antialiasing_sharpening: { label: '抗锯齿锐化', help: '抗锯齿之后的锐化强度。' },
  driver: { label: '图形 API', help: '渲染后端，例如 dx11、dx12、vulkan（取决于客户端支持）。', kind: 'enum', options: [{ value: 'dx11', label: 'DirectX 11' }, { value: 'dx12', label: 'DirectX 12' }, { value: 'vulkan', label: 'Vulkan' }] },
  enableHdr: { label: '启用 HDR', help: 'HDR 输出，需要支持 HDR 的显示器和系统设置。' },
  fpsLimit: { label: '帧率上限', help: '游戏内帧率上限；0 表示不限制。', kind: 'number', unit: 'FPS', min: 0, max: 1000, step: 1 },
  rayReconstruction: { label: '光线重建', help: 'NVIDIA DLSS Ray Reconstruction，用 AI 改善光追降噪与重建。' },
  menuFpsLimit: { label: '菜单帧率上限', help: '机库/菜单界面的帧率上限；0 表示不限制。', kind: 'number', unit: 'FPS', min: 0, max: 1000, step: 1 },
  dlssLegacyMode: { label: 'DLSS 传统模式', help: 'DLSS 的兼容/传统预设，auto 为自动。' },

  // graphics
  rendinstDistMul: { label: '场景物件可见距离', help: '载具、建筑等场景实例的绘制距离倍率；降低可提升帧率。', kind: 'number', step: 0.05, min: 0.1, max: 2 },
  physicsQuality: { label: '物理质量', help: '物理模拟精度与碎片/悬挂等效果细节。' },
  ssaa: { label: '超采样 SSAA', help: '屏幕超采样倍率；1 表示关闭，越高越清晰也越吃显卡。', kind: 'number', step: 0.25, min: 0.5, max: 4 },
  riGpuObjects: { label: 'GPU 场景物件', help: '使用 GPU 处理场景物件渲染与剔除。' },
  dirtSubDiv: { label: '污渍/泥土细分', help: '载具污渍与泥土细节的纹理细分级别。' },
  compatibilityShadowQuality: { label: '兼容阴影质量', help: '兼容渲染路径下的阴影质量。', kind: 'text' },
  backgroundScale: { label: '背景分辨率缩放', help: '背景/远景渲染分辨率的缩放。', kind: 'number', step: 0.05, min: 0.5, max: 2 },
  shadowQuality: { label: '阴影质量', help: '阴影的分辨率、距离与过滤质量。', kind: 'text' },
  landquality: { label: '地形质量', help: '地形网格与地表细节质量等级。' },
  mirrorQuality: { label: '后视镜质量', help: '载具后视镜/镜面反射的质量等级。' },
  clipmapScale: { label: 'Clipmap 缩放', help: '地形/场景裁剪贴图（clipmap）覆盖范围倍率。', kind: 'number', step: 0.1, min: 0.5, max: 3 },
  anisotropy: { label: '各向异性过滤', help: '纹理各向异性过滤倍数（常见 1/2/4/8/16）。' },
  fxTarget: { label: '特效画质档', help: '粒子、爆炸、火花等特效的目标质量档位。', kind: 'text' },
  waterEffectsQuality: { label: '水面特效质量', help: '水花、波浪、岸边水效的质量。', kind: 'text' },
  advancedShore: { label: '高级海岸效果', help: '更丰富的水岸、浪花与泡沫效果。' },
  cloudsQuality: { label: '云层质量', help: '云层细节、体积云或天空云量质量。' },
  fxDensityMul: { label: '特效密度倍率', help: '粒子/特效的密度倍率，降低可减少显卡开销。', kind: 'number', step: 0.1, min: 0.1, max: 2 },
  enableSuspensionAnimation: { label: '悬挂动画', help: '载具悬挂的视觉动画开关。' },
  tireTracksQuality: { label: '轮胎痕迹质量', help: '轮胎/履带留下的轨迹质量。' },
  panoramaResolution: { label: '全景分辨率', help: '天空/全景环境的贴图分辨率。' },
  lenseFlares: { label: '镜头光晕', help: '启用镜头光晕（lens flare）视觉特效。' },
  giQuality: { label: '全局光照质量', help: '全局光照（GI）质量。', kind: 'text' },
  waterQuality: { label: '水面质量', help: '水面反射、波浪和着色质量。', kind: 'text' },
  texquality: { label: '纹理质量', help: '贴图分辨率质量：low / medium / high / ultrahigh。', kind: 'text' },
  displacementQuality: { label: '置换贴图质量', help: '地形/材质置换细节的质量等级。' },
  lastClipSize: { label: '裁剪图尺寸', help: '场景裁剪/裁剪贴图的内部尺寸，通常无需修改。' },
  skyQuality: { label: '天空质量', help: '天空盒与大气效果质量等级。' },
  grassRadiusMul: { label: '草地半径倍率', help: '草地生成与可见范围的倍率；降低可显著提升帧率。', kind: 'number', step: 0.05, min: 0, max: 1 },
  contactShadowsQuality: { label: '接触阴影质量', help: '物体接触区域的短距离阴影质量；0 表示关闭。' },
  enableBVH: { label: '启用 BVH', help: '启用光线追踪用的 BVH 加速结构。' },
  bvhMode: { label: 'BVH 模式', help: '光追 BVH 的构建/使用模式，off 为关闭。', kind: 'text' },
  bvhRiGenRange: { label: 'BVH 范围', help: '光追 BVH 场景生成的距离范围（内部参数）。' },
  RTRRes: { label: '光追反射分辨率', help: '光线追踪反射分辨率档位，例如 half。', kind: 'text' },
  motionBlurStrength: { label: '运动模糊强度', help: '运动模糊强度；0 表示关闭。' },
  enableRTSM: { label: '光追阴影', help: '光线追踪阴影（RTSM）模式，off 关闭。', kind: 'text' },
  motionBlurCancelCamera: { label: '相机转动取消运动模糊', help: '相机快速转动时自动取消/减弱运动模糊。' },
  RTAOQuality: { label: '光追环境光遮蔽', help: 'RTAO 质量，off 表示关闭。', kind: 'text' },
  RTRWaterRes: { label: '光追水面反射分辨率', help: '光追水面反射分辨率档位。', kind: 'text' },
  RTRTranslucent: { label: '光追半透明', help: '半透明物体上的光追反射/折射效果，off 关闭。', kind: 'text' },
  PTGIQuality: { label: '路径追踪 GI', help: '路径追踪全局光照质量，off 关闭。', kind: 'text' },
  RTSMQuality: { label: '光追阴影质量', help: '光线追踪阴影质量档位。', kind: 'text' },
  RTRQuality: { label: '光追反射质量', help: '光线追踪反射质量，off 关闭。', kind: 'text' },
  RTRWater: { label: '光追水面', help: '水面光线追踪反射开关。' },
  fxQuality: { label: '特效质量', help: '粒子/爆炸等特效整体质量。', kind: 'text' },
  bloomQuality: { label: '泛光质量', help: '泛光（bloom）质量等级。' },
  fxDistortionStrength: { label: '特效扭曲强度', help: '热浪/爆炸等屏幕扭曲效果强度。', kind: 'number', step: 0.1, min: 0, max: 3 },
  volfogQuality: { label: '体积雾质量', help: '体积雾质量，off 关闭。', kind: 'text' },
  RTDecals: { label: '光追贴花', help: '光线追踪贴花（decals）效果开关。' },
  rendinstExDistMul: { label: '额外物件可见距离', help: '扩展场景物件的可见距离倍率，降低可省性能。', kind: 'number', step: 0.05, min: 0.1, max: 2 },
  localTone: { label: '局部色调映射', help: '局部色调映射/曝光补偿开关。' },

  // render
  staticShadowsOnEffects: { label: '特效静态阴影', help: '在特效上使用静态阴影。' },
  haze: { label: '雾/霭', help: '启用大气雾（haze）。' },
  shadows: { label: '阴影', help: '阴影总开关。' },
  selfReflection: { label: '自反射', help: '载具模型对自身的反射效果。' },
  ssaoQuality: { label: 'SSAO 质量', help: '屏幕空间环境光遮蔽质量。' },
  ssrQuality: { label: 'SSR 质量', help: '屏幕空间反射质量。' },
  rendinstGlobalShadows: { label: '场景物件全局阴影', help: '场景物件投下的全局阴影。' },
  maxaa: { label: '最大 AA', help: 'DirectX 路径的最大抗锯齿级别（内部参数）。' },

  // gameplay
  enableVR: { label: '启用 VR', help: '启用虚拟现实（VR）模式；需要 VR 头显与对应运行环境。' },

  // sound
  fmod_sound_enable: { label: '启用 FMOD 声音', help: 'FMOD 音频后端总开关；关闭可能直接没有声音。' },
  speakerMode: { label: '扬声器模式', help: '音频输出模式：auto、headphones、stereo、5.1、7.1 等。', kind: 'enum', options: [{ value: 'auto', label: '自动' }, { value: 'headphones', label: '耳机' }, { value: 'stereo', label: '立体声' }, { value: '5.1', label: '5.1 环绕' }, { value: '7.1', label: '7.1 环绕' }] },
  enable_mod: { label: '自定义音效 Mod', help: '允许游戏加载 sound/mod 下的音效 Mod；WT Studio 写回音效会自动打开。' },
  useLoopsForGunSound: { label: '飞机机炮循环音', help: '用循环方式播放飞机速射机炮连射音效。' },
  useLoopsForGMGunSound: { label: '地面/舰船机炮循环音', help: '地面/舰船速射机炮使用循环连射音效。' },

  // download
  upl_speed_rate: { label: '上传限速', help: '启动器/做种上传限速值，0 表示不限制。', kind: 'number', unit: 'KB/s', min: 0, step: 100 },
  seeding_on: { label: '下载后做种', help: 'P2P 下载完成后继续做种上传。' },
  peer_exchange: { label: 'P2P 节点交换', help: '启用对等节点/peer 交换。' },
  dnl_limit: { label: '启用下载限速', help: '是否启用启动器下载限速。' },
  DHT: { label: 'DHT', help: '启用 BitTorrent 分布式哈希表（DHT）。' },
  upl_limit: { label: '启用上传限速', help: '是否启用上传限速。' },
  dnl_speed_rate: { label: '下载限速', help: '启动器下载限速值，0 表示不限制。', kind: 'number', unit: 'KB/s', min: 0, step: 100 },
  UTP2: { label: 'uTP2', help: '使用 uTP2 传输协议（P2P）。' },

  // launcher
  startup_with_windows: { label: '开机启动', help: '随 Windows 登录自动启动游戏启动器。' },
  bg_tray: { label: '后台托盘', help: '关闭窗口后最小化到系统托盘继续运行。' },
  hide_to_tray_option: { label: '托盘选项', help: '在启动器设置里显示“隐藏到托盘”的选项。' },
  bg_update: { label: '后台更新', help: '启动器在后台下载/安装更新。' },

  // yunetwork
  curCircuit: { label: '当前线路', help: '云网络/对战线路，production 表示正式线路。' }
}

const GENERIC_FIELD: BlkFieldMeta = { label: '', help: '' }

export function getBlockMeta(name: string): BlkBlockMeta | null {
  return BLK_BLOCKS[name] ?? null
}

export function getFieldMeta(blockPath: string, name: string): BlkFieldMeta {
  const byPath = blockPath ? BLK_FIELDS[`${blockPath}.${name}`] : undefined
  const global = BLK_FIELDS[name]
  const merged = byPath ?? global ?? GENERIC_FIELD
  return {
    ...merged,
    label: merged.label || name,
    help: merged.help || '当前版本尚未收录这个参数的说明；可以按源码/启动器含义编辑，或保留原值。'
  }
}

/** True when there is no curated explanation for this key. */
export function isUnknownField(blockPath: string, name: string): boolean {
  return !(blockPath && BLK_FIELDS[`${blockPath}.${name}`]) && !BLK_FIELDS[name]
}
