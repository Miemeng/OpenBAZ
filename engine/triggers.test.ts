/**
 * 触发器批次（第 99 组）的端到端测试：主动 priority / 主动 condition /
 * `trigger.target` / `on_card_stat_changed` / 状态到期 / 可配置限流窗口。
 *
 * 只验证**行为**（谁先动、谁挨打、谁回血、广播了什么），不复述文档。
 */
import { describe, expect, it } from 'vitest'

import { runBattle, type BattleResult } from './tick.ts'
import type { Ability, BattleOptions, Card, FrameEvent, TriggerSpec } from './types.ts'

function card(id: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    name: id,
    version: 1,
    cooldown: 1.0,
    size: 'small',
    rarity: 'bronze',
    stats: { atk: 1 },
    abilities: [],
    ...overrides,
  }
}

function active(priority?: number, condition?: Ability['condition']): Ability {
  return {
    id: 1,
    kind: 'active',
    actions: [{ do: 'deal_damage', target: 'enemy_player', amount: { ref: 'self.atk' } }],
    ...(priority === undefined ? {} : { priority }),
    ...(condition === undefined ? {} : { condition }),
  }
}

function passive(body: Partial<Ability> & { trigger: TriggerSpec }): Ability {
  return { id: 2, kind: 'passive', actions: [], ...body }
}

function battle(
  boardA: readonly Card[],
  boardB: readonly Card[],
  overrides: Partial<BattleOptions> = {},
): BattleResult {
  return runBattle({
    seed: 7,
    playerAName: 'A',
    playerBName: 'B',
    boardA: boardA.map((entry, index) => ({ card: entry, slot: index + 1 })),
    boardB: boardB.map((entry, index) => ({ card: entry, slot: index + 1 })),
    captureFrames: true,
    ...overrides,
  })
}

function hpB(result: BattleResult): number {
  return result.state.players[2].hp
}

function eventsOf(result: BattleResult, word: string): FrameEvent[] {
  return result.frames.flatMap((frame) => frame.events).filter((event) => event.event === word)
}

describe('主动 priority（AN.2 / AO.5）', () => {
  it('同一次触发帧里高优先级先结算', () => {
    const result = battle(
      [card('high', { abilities: [active(9)] }), card('low', { abilities: [active(1)] })],
      [card('dummy', { cooldown: -1 })],
    )
    const actors = result.log.filter((entry) => entry.sourceKind === 'active').map((entry) => entry.actor)
    expect(actors.indexOf('1-high-1')).toBeLessThan(actors.indexOf('1-low-2'))
  })
})

describe('主动 condition（AN.5 = D）', () => {
  it('释放时条件不满足 ⇒ 不结算', () => {
    const blocked = battle(
      [card('guarded', { stats: { atk: 300 }, abilities: [active(undefined, { cmp: 'gt', left: { ref: 'self.atk' }, right: 999 })] })],
      [card('dummy', { cooldown: -1 })],
    )
    // 条件不满足 ⇒ 该主动永不结算，等满 180s 超时，B 方血量不动
    expect(hpB(blocked)).toBe(300)

    const plain = battle([card('plain', { stats: { atk: 300 }, abilities: [active()] })], [card('dummy', { cooldown: -1 })])
    expect(hpB(plain)).toBe(0)
  })
})

describe('trigger.target（AP.3）', () => {
  it('按事件目标筛：命中侧唤醒、非命中侧不唤醒', () => {
    const freezer = card('freezer', {
      abilities: [
        { id: 1, kind: 'active', actions: [{ do: 'apply_status', target: 'all_enemy_cards', status: 'freeze', seconds: 1 }] },
      ],
    })
    const watcher = (target: 'own' | 'enemy') =>
      card(`watch-${target}`, {
        cooldown: -1,
        abilities: [
          passive({
            trigger: { event: 'on_card_frozen', target: { side: target } },
            actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
          }),
        ],
      })

    // 事件卡 = 被冻的那张：freezer 冻的是 `all_enemy_cards`，落到 B 侧的 watcher 身上
    // ⇒ 触发者视角 `own` 命中、`enemy` 不命中
    expect(eventsOf(battle([freezer], [watcher('own')], { hpB: 300 }), 'on_player_healed').length).toBeGreaterThan(0)
    expect(eventsOf(battle([freezer], [watcher('enemy')], { hpB: 300 }), 'on_player_healed').length).toBe(0)
  })
})

describe('on_card_stat_changed（第 99 组新增）', () => {
  const buffer = (amount: number) =>
    card('buffer', {
      abilities: [{ id: 1, kind: 'active', actions: [{ do: 'gain_stat', target: 'all_own_cards', stat: 'atk', amount }] }],
    })
  const watcher = (stats: string[]) =>
    card('statwatch', {
      cooldown: -1,
      abilities: [
        passive({
          trigger: { event: 'on_card_stat_changed', stat: stats },
          actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
        }),
      ],
    })

  it('命中属性名才唤醒（带符号增量）', () => {
    const hit = battle([buffer(2)], [watcher(['atk'])], { hpB: 300 })
    expect(eventsOf(hit, 'on_player_healed').length).toBeGreaterThan(0)

    const miss = battle([buffer(2)], [watcher(['shield'])], { hpB: 300 })
    expect(eventsOf(miss, 'on_player_healed').length).toBe(0)
  })

  it('增量 = 0 不广播', () => {
    expect(hpB(battle([buffer(0)], [watcher(['atk'])], { hpB: 100, maxHpB: 300 }))).toBe(100)
  })
})

describe('状态自然到期（AP.1 / AP.2）', () => {
  it('到期时广播到期词，且带 remaining_before / remaining_after', () => {
    const hastener = card('hastener', {
      abilities: [
        { id: 1, kind: 'active', actions: [{ do: 'apply_status', target: 'all_own_cards', status: 'haste', seconds: 0.25 }] },
      ],
    })
    const listener = card('listener', {
      cooldown: -1,
      abilities: [
        passive({
          trigger: { event: 'on_card_hasted' },
          condition: { cmp: 'gt', left: { var: 'remaining_after' }, right: 0 },
          actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
        }),
      ],
    })
    const result = battle([hastener], [listener], { hpB: 300 })
    expect(eventsOf(result, 'on_player_healed').length).toBeGreaterThan(0)

    const expired = eventsOf(result, 'on_card_haste_expired')
    expect(expired.length).toBeGreaterThan(0)
    expect(expired[0]?.targetKey).toBe('card:1-hastener-1')
  })
})

describe('可配置限流窗口（AN.3 = A）', () => {
  it('不是 5cs 的整数倍 ⇒ 抛错', () => {
    expect(() =>
      battle([card('a', { abilities: [active()] })], [card('b', { cooldown: -1 })], { releaseWindowCs: 7 }),
    ).toThrow(/正整数倍/)
  })

  it('窗口变大 ⇒ 同一被动释放次数变少', () => {
    // 行动周期钳到 ≥ 1s ⇒ 单条 active 每秒只有 1 次伤害，20cs 与 100cs 窗口都是「每击一条」，
    // 看不出差别。用 multicast 5 让一秒内叠出 5 次伤害：20cs 窗口能跟上，100cs 窗口要排队。
    const attacker = card('attacker', { cooldown: 100, multicast: 5, abilities: [active()] })
    const healer = card('healer', {
      cooldown: -1,
      abilities: [
        passive({
          trigger: { event: 'on_player_damaged' },
          actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
        }),
      ],
    })
    const fast = battle([attacker], [healer], { hpB: 300 })
    const slow = battle([attacker], [healer], { hpB: 300, releaseWindowCs: 100 })
    expect(eventsOf(fast, 'on_player_healed').length).toBeGreaterThan(
      eventsOf(slow, 'on_player_healed').length,
    )
  })
})

describe('属性变化按属性拆分来源（AQ.3 = A + 拆分）', () => {
  it('一个动作组改同一张卡的两个属性 ⇒ 两条事件、来源键不同', () => {
    const grower = card('grower', {
      abilities: [
        {
          id: 1,
          kind: 'active',
          actions: [
            { do: 'gain_stat', target: 'all_own_cards', stat: 'atk', amount: 1 },
            { do: 'gain_stat', target: 'all_own_cards', stat: 'shield', amount: 1 },
          ],
        },
      ],
    })
    const listener = card('listener', {
      cooldown: -1,
      abilities: [
        passive({
          trigger: { event: 'on_card_stat_changed', stat: ['atk'] },
          actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
        }),
      ],
    })
    const result = battle([grower, listener], [card('dummy', { cooldown: -1 })], { hpB: 300 })

    const changes = eventsOf(result, 'on_card_stat_changed')
    const stats = new Set(changes.map((event) => event.sourceKey.split('#')[1]))
    expect(stats.has('atk')).toBe(true)
    expect(stats.has('shield')).toBe(true)
    // 只监听 atk 的被动照样收到
    expect(eventsOf(result, 'on_player_healed').length).toBeGreaterThan(0)
  })
})
