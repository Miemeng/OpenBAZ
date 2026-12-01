// 结构化摘要的单元测试：钉住"规范化""与语言无关""只含固定字段投影"三个性质。
//
// 为什么这三条最重要：
//   · **规范化** ⇒ 同一结构必然得到同一字符串（不依赖对象键写入顺序）；
//   · **与语言无关 / 与日志阈值无关** ⇒ 换 `locale` 或 `logLevel` 不该让回归基准变红；
//   · **固定字段投影** ⇒ 摘要不受活对象后续回写、玩家名、卡名与新增运行时字段影响。

import { describe, expect, it } from 'vitest'

import { formatAction } from '../engine/log.ts'
import { runBattle } from '../engine/tick.ts'
import type { BattleOptions, Card, LocaleTable, Skill } from '../engine/types.ts'
import { battleDigest, canonicalJson } from './digest.ts'

/** 一张纯被动卡（无动作）⇒ 对局只会走到超时，跑得快且没有随机分支 */
const PASSIVE_CARD: Card = {
  id: 'c1',
  name: '试验卡',
  version: 1,
  size: 'small',
  cooldown: -1,
  rarity: 'bronze',
  stats: { atk: 1 },
}

/** 会在 105cs 结算一次主动行动的卡：状态、数值与玩家伤害各一条 effect */
const ACTIVE_CARD: Card = {
  id: 'active_card',
  name: '试验卡',
  version: 1,
  size: 'small',
  // 周期下限 100cs；105 是 5cs 处理点、但不是 20cs 边界
  cooldown: 105,
  rarity: 'bronze',
  stats: { atk: 3 },
  abilities: [
    {
      id: 1,
      kind: 'active',
      actions: [
        { do: 'apply_status', target: 'self', status: 'haste', seconds: 1 },
        { do: 'gain_stat', target: 'self', stat: 'atk', amount: 2 },
        { do: 'deal_damage', target: 'enemy_player', amount: { ref: 'self.atk' } },
      ],
    },
  ],
}

/** 既无触发器也无光环的技能 ⇒ 开局记一条 NOTE，但不影响判定 */
const INERT_SKILL: Skill = {
  id: 'inert',
  name: '空转技能',
  version: 1,
  rarity: 'bronze',
  stats: {},
  actions: [],
}

/** 开局给对手挂 2 层灼烧：第一次跳伤落在 50cs（不是 20cs 的整数倍） */
const BURN_SKILL: Skill = {
  id: 'burn_skill',
  name: '点燃',
  version: 1,
  rarity: 'bronze',
  trigger: { event: 'battle_start' },
  stats: {},
  actions: [{ do: 'gain_stat', target: 'enemy_player', stat: 'burn', amount: 2 }],
}

function combatOptions(seed = 7, extra: Partial<BattleOptions> = {}): BattleOptions {
  return {
    seed,
    playerAName: '玩家A',
    playerBName: '玩家B',
    boardA: [{ card: ACTIVE_CARD, slot: 1 }],
    boardB: [],
    hpA: 100,
    maxHpA: 100,
    // 3 点血 ⇒ 第一次主动行动（105cs）即结束对局，测试不必跑满 180s
    hpB: 3,
    maxHpB: 3,
    ...extra,
  }
}

function optionsOf(seed: number, locale?: LocaleTable): BattleOptions {
  return {
    seed,
    playerAName: '玩家A',
    playerBName: '玩家B',
    boardA: [{ card: PASSIVE_CARD, slot: 1 }],
    boardB: [],
    hpA: 100,
    maxHpA: 100,
    hpB: 100,
    maxHpB: 100,
    ...(locale === undefined ? {} : { locale }),
  }
}

describe('canonicalJson（规范化序列化）', () => {
  it('对象键排序 ⇒ 同样的结构必然是同样的字符串', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }))
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
  })

  it('跳过 undefined 键；数组保序；非有限数写 null', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}')
    expect(canonicalJson([2, 1])).toBe('[2,1]')
    expect(canonicalJson(Number.NaN)).toBe('null')
  })
})

describe('battleDigest（固定字段投影）', () => {
  it('不含 messages、玩家名、卡名或活对象字段', () => {
    const result = runBattle(combatOptions(7, { skillsA: [INERT_SKILL] }))
    const digest = battleDigest(result)

    expect(result.state.messages.length).toBeGreaterThan(0)
    expect(result.log.length).toBeGreaterThan(0)

    expect(digest).not.toContain('"messages"')
    expect(digest).not.toContain('玩家A')
    expect(digest).not.toContain('试验卡')
    expect(digest).not.toContain('空转技能')
    expect(digest).not.toContain('"gaugeCs"')
    expect(digest).not.toContain('"destroyed"')
    expect(digest).not.toContain('"statuses"')
    expect(digest).not.toContain('"lines"')
  })

  it('不同 logLevel ⇒ 摘要逐字节相同（消息不进摘要）', () => {
    const quiet = battleDigest(
      runBattle(combatOptions(7, { skillsA: [INERT_SKILL], logLevel: 'error' })),
    )
    const verbose = battleDigest(
      runBattle(combatOptions(7, { skillsA: [INERT_SKILL], logLevel: 'debug' })),
    )
    expect(verbose).toBe(quiet)
  })

  it('不同语言表 ⇒ 摘要逐字节相同', () => {
    const plain = battleDigest(runBattle(combatOptions(7, { skillsA: [INERT_SKILL] })))
    const withLocale = battleDigest(
      runBattle(
        combatOptions(7, {
          skillsA: [INERT_SKILL],
          locale: {
            'skill.no_trigger_no_aura': 'skill {skill} has no trigger and no aura',
            'stack_limit.truncated': '{stat} capped at {limit}',
          },
        }),
      ),
    )
    expect(withLocale).toBe(plain)
  })

  it('效果数值字段与卡牌稳定投影都保留', () => {
    const result = runBattle(combatOptions())
    expect(result.victory).toBe('hp')
    const digest = battleDigest(result)

    expect(digest).toContain('"kind":"status"')
    expect(digest).toContain('"status":"haste"')
    expect(digest).toContain('"durationSeconds":1')
    expect(digest).toContain('"kind":"stat"')
    expect(digest).toContain('"stat":"atk"')
    expect(digest).toContain('"kind":"damage"')
    expect(digest).toContain('"amount":3')
    expect(digest).toContain('"hpAfter":0')
    // 卡牌只投影稳定标识与定位，不序列化 BoardCard / Card 活对象
    expect(digest).toContain(
      '"card":{"cardId":"active_card","instanceId":"1-active_card-1","owner":1,"slot":1}',
    )
  })

  it('不同 seed ⇒ 摘要不同（seed 进摘要）', () => {
    expect(battleDigest(runBattle(optionsOf(8)))).not.toBe(battleDigest(runBattle(optionsOf(7))))
  })

  it('摘要覆盖终局与双方读数', () => {
    const digest = battleDigest(runBattle(combatOptions()))
    expect(digest).toContain('"victory":"hp"')
    expect(digest).toContain('"seed":7')
    expect(digest).toContain('"finished":true')
    expect(digest).toContain('"winner":1')
    expect(digest).toContain('"players":')
    expect(digest).toContain('"maxHp":3')
  })
})

describe('ActionLog 的真实结算时间', () => {
  it('5cs 处理点但非 20cs 边界：cs 是真实全局时间，不是 tick × 20', () => {
    const result = runBattle(combatOptions())
    const log = result.log[0]

    expect(log).toBeDefined()
    if (log === undefined) return
    expect(log.cs).toBe(105)
    expect(log.tick).toBe(5)

    const title = formatAction(result.state, log)[0] ?? ''
    expect(title).toContain('[t=  5|  1.1s]')
    // 旧口径 tick × 20 = 100cs 会显示 1.0s
    expect(title).not.toContain('1.0s')
  })

  it('DOT 跳伤落在非 20cs 边界：50cs / 触发帧 2', () => {
    const result = runBattle(
      combatOptions(7, {
        // 纯被动卡：不产生主动击杀，让对局由 50cs 的灼烧跳伤结束
        boardA: [{ card: PASSIVE_CARD, slot: 1 }],
        skillsA: [BURN_SKILL],
        hpB: 1,
        maxHpB: 1,
      }),
    )
    const dotLog = result.log.find((entry) => entry.sourceKind === 'dot')

    expect(dotLog).toBeDefined()
    if (dotLog === undefined) return
    expect(dotLog.cs).toBe(50)
    expect(dotLog.tick).toBe(2)

    const title = formatAction(result.state, dotLog)[0] ?? ''
    expect(title).toContain('[t=  2|  0.5s]')
    // 旧口径 tick × 20 = 40cs 会显示 0.4s
    expect(title).not.toContain('0.4s')
  })
})
