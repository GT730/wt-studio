export interface CatalogEntry {
  group: string
  purpose: string
  readOnly?: boolean
}

const SYS: Record<string, string> = {
  '_common_languages.csv': '国家名称、语言/平台相关通用词',
  '_keyboard.csv': '按键名称',
  '_missing.csv': '空占位表（5 列、0 行）',
  '_online.csv': '在线商店/货币图标/URL 等',
  'benchmark.csv': '性能测试界面',
  'controls.csv': '按键绑定/操作说明',
  'inf.csv': '杂项提示、热键/说明等信息',
  'matching.csv': '匹配/联机错误提示',
  'pc_UiMessages.csv': '客户端进度、弹窗等消息'
}

const MENU: Record<string, string> = {
  'menu.csv': '主菜单（5,341 条，菜单里最大表）',
  'menu_chat.csv': '聊天界面',
  'menu_clan.csv': '联队界面',
  'menu_debriefing.csv': '战斗结算',
  'menu_discount_description.csv': '折扣说明',
  'menu_events.csv': '活动界面',
  'menu_multiplayer.csv': '多人游戏界面',
  'menu_options.csv': '选项',
  'shop.csv': '商店/订阅入口',
  'ui.csv': 'HUD/战斗界面/伤害提示'
}

const MISSIONS: Record<string, string> = {
  'missions_briefing.csv': '任务简报',
  'missions_campaign.csv': '战役',
  'missions_chapters.csv': '章节/章节说明',
  'missions_debriefings.csv': '任务结算',
  'missions_dynamic.csv': '动态任务',
  'missions_fails.csv': '任务失败文案',
  'missions_hints.csv': '任务内提示（大量长文本）',
  'missions_locations.csv': '任务地点',
  'missions_objectives.csv': '任务目标',
  'missions_pilots.csv': '任务飞行员',
  'missions_single.csv': '单人任务',
  'missions_training.csv': '训练任务',
  'missions_tutorial.csv': '教程任务',
  'missions_versus.csv': '对抗任务文本',
  'speech_coral_sea.csv': '珊瑚海语音字幕',
  'speech_guadalcanal.csv': '瓜达尔卡纳尔语音字幕',
  'speech_honolulu.csv': '珍珠港/火奴鲁鲁语音字幕',
  'speech_midway.csv': '中途岛语音字幕',
  'speech_tutorial.csv': '教程语音字幕',
  'speech_video.csv': '过场视频字幕',
  'speech_wake_island.csv': '威克岛语音字幕',
  'worldwar.csv': '世界大战模式界面与文本'
}

const UNLOCKS: Record<string, string> = {
  'unlocks_achievements.csv': '成就/任务奖励',
  'unlocks_attachables.csv': '挂件分类/挂件',
  'unlocks_challenges.csv': '挑战任务',
  'unlocks_conditions.csv': '解锁条件',
  'unlocks_decals.csv': '贴花/贴花位',
  'unlocks_medals.csv': '勋章',
  'unlocks_skins.csv': '涂装（唯一大量按载具基名做键的文件）',
  'unlocks_streaks.csv': '连杀/即时奖励'
}

const UNITS: Record<string, string> = {
  'units_modifications.csv': '改装件、升级项、引擎/雷达等名称说明（通用，不按载具 ID 分键）',
  'units_weaponry.csv': '武器、弹药、爆炸物等名称说明（通用，不按载具 ID 分键）'
}

const ENCY: Record<string, string> = {
  'encyclopedia.csv': '游戏百科/教程长文（179 条但跨行极多）',
  'encyclopedia_tips.csv': '加载提示（165 条）'
}

export function catalogFor(name: string): CatalogEntry {
  if (name === 'units.csv') return { group: '核心单位名称', purpose: '载具/单位名称表：所有后缀规则与标注的核心' }
  if (name === 'localization.blk') return { group: '配置/注册', purpose: '本地化注册表/加载清单（locTable 列 54 个 CSV；text_translation 列 21 种语言）', readOnly: false }
  if (name.startsWith('units.csv.backup')) return { group: '回退备份', purpose: '修改前原版 units.csv；回退备份（不在 locTable 里，不会被加载）', readOnly: true }
  if (SYS[name]) return { group: '系统/注册/提示', purpose: SYS[name] }
  if (MENU[name]) return { group: '主菜单/界面/商店', purpose: MENU[name] }
  if (MISSIONS[name]) return { group: '任务/战役/语音', purpose: MISSIONS[name] }
  if (UNLOCKS[name]) return { group: '解锁/奖励/涂装', purpose: UNLOCKS[name] }
  if (UNITS[name]) return { group: '单位关联（武器/改装）', purpose: UNITS[name] }
  if (ENCY[name]) return { group: '百科/帮助', purpose: ENCY[name] }
  return { group: '其他', purpose: '其他本地化文本' }
}

export const GROUP_ORDER = [
  '核心单位名称',
  '主菜单/界面/商店',
  '任务/战役/语音',
  '单位关联（武器/改装）',
  '解锁/奖励/涂装',
  '系统/注册/提示',
  '百科/帮助',
  '配置/注册',
  '回退备份',
  '其他'
]

export const CSV_FILE_NAMES: string[] = [
  ...Object.keys(SYS),
  ...Object.keys(MENU),
  ...Object.keys(UNITS),
  ...Object.keys(UNLOCKS),
  ...Object.keys(ENCY),
  ...Object.keys(MISSIONS),
  'units.csv'
]
