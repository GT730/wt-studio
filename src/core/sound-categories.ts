export interface SoundCategoryInfo {
  id: string
  label: string
}

/** Friendly categories for the game's sound bank filenames (War Thunder 2.59 sample). */
export const SOUND_CATEGORIES: SoundCategoryInfo[] = [
  { id: 'crew', label: '乘员组语音' },
  { id: 'radio', label: '对话与无线电' },
  { id: 'aircraft', label: '飞机音效' },
  { id: 'ground', label: '地面载具' },
  { id: 'naval', label: '舰船音效' },
  { id: 'infantry', label: '步兵音效' },
  { id: 'master', label: '主混音 / 总线' },
  { id: 'event', label: '活动与特殊' },
  { id: 'other', label: '其他音效' }
]

export function soundCategoryFor(name: string): SoundCategoryInfo {
  const n = name.toLowerCase()
  if (/^_?crew_dialogs/.test(n)) return SOUND_CATEGORIES[0]
  if (/^_?dialogs/.test(n)) return SOUND_CATEGORIES[1]
  if (n.startsWith('aircraft_')) return SOUND_CATEGORIES[2]
  if (n.startsWith('tanks_') || n.startsWith('tracked_vehicles')) return SOUND_CATEGORIES[3]
  if (n.startsWith('ships_')) return SOUND_CATEGORIES[4]
  if (n.startsWith('infantry_')) return SOUND_CATEGORIES[5]
  if (n.startsWith('masterbank')) return SOUND_CATEGORIES[6]
  if (n.startsWith('event') || n.startsWith('football') || n.startsWith('showroom')) return SOUND_CATEGORIES[7]
  return SOUND_CATEGORIES[8]
}
