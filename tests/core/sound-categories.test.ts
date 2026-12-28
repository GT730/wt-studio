import { describe, expect, it } from 'vitest'
import { soundCategoryFor } from '../../src/core/sound-categories'

describe('sound bank categories', () => {
  it('labels crew voice, radio, aircraft, ground, naval and infantry banks', () => {
    expect(soundCategoryFor('_crew_dialogs_ground_zh.assets.bank').label).toBe('乘员组语音')
    expect(soundCategoryFor('_crew_dialogs_common_en.assets.bank').label).toBe('乘员组语音')
    expect(soundCategoryFor('crew_dialogs_naval_ru.bank').label).toBe('乘员组语音')
    expect(soundCategoryFor('_dialogs_en.assets.bank').label).toBe('对话与无线电')
    expect(soundCategoryFor('dialogs_chat_cz.assets.bank').label).toBe('对话与无线电')
    expect(soundCategoryFor('aircraft_gui.assets.bank').label).toBe('飞机音效')
    expect(soundCategoryFor('tanks_engines.assets.bank').label).toBe('地面载具')
    expect(soundCategoryFor('ships_weapons.assets.bank').label).toBe('舰船音效')
    expect(soundCategoryFor('infantry_voices.assets.bank').label).toBe('步兵音效')
    expect(soundCategoryFor('masterbank.assets.bank').label).toBe('主混音 / 总线')
    expect(soundCategoryFor('event.assets.bank').label).toBe('活动与特殊')
    expect(soundCategoryFor('custom_pack.assets.bank').label).toBe('其他音效')
  })
})
