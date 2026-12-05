/**
 * 终局原子结算（《审阅.md》§AO.2，第 101 组）的端到端测试。
 *
 * 口径（RW 2026-12-04 确认）：
 *  - 一个结算单位 = 一条 `ActionSpec`（含它的全部目标），或**同一 cs 到点的双方持续效果**；
 *  - 单位内先完成所有效果、写日志与回放事件，再判胜；
 *  - 判胜后不再执行同组后续条目、同刻后续动作、已入队及待释放的普通触发器；
 *  - 单杀 / 双杀都归 `victory: 'hp'`；只有到 18000cs 且本刻结算后双方仍存活才是 `timeout`；
 *  - 双杀保留 `draw: true`、`winner: 1`。
 */
import { describe, expect, it } from 'vitest'

import { runBattle, type BattleResult } from './tick.ts'
import type { Ability, BattleOptions, Card, FrameEvent } from './types.ts'

function card(id: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    name: id,
    version: 1,
    cooldown: -1,
    size: 'small',
    rarity: 'bronze',
    stats: {},
    abilities: [],
    ...overrides,
  }
}

/** 主动：一个 / 多个动作（`ActionSpec` 列表）。 */
function active(actions: Ability['actions']): Ability {
  return { id: 1, kind: 'active', actions }
}

/** 被动：给触发词与动作。 */
function passive(event: string, actions: Ability['actions']): Ability {
  return { id: 2, kind: 'passive', trigger: { event }, actions }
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

function hpOf(result: BattleResult, side: 1 | 2): number {
  return result.state.players[side].hp
}

function eventsOf(result: BattleResult, word: string): FrameEvent[] {
  return result.frames.flatMap((frame) => frame.events).filter((event) => event.event === word)
}

describe('终局原子结算（AO.2 / 第 101 组）', () => {
  it('① 一条直接动作打死双方：两个目标都记日志，终局为 hp + 平局', () => {
    const killer = card('killer', {
      stats: { atk: 100 },
      cooldown: 100,
      abilities: [active([{ do: 'deal_damage', target: 'all_players', amount: { ref: 'self.atk' } }])],
    })
    const result = battle([killer], [card('dummy')], { hpA: 10, maxHpA: 10, hpB: 10, maxHpB: 10 })

    expect(hpOf(result, 1)).toBe(0)
    expect(hpOf(result, 2)).toBe(0)
    expect(result.state.draw).toBe(true)
    expect(result.state.winner).toBe(1)
    expect(result.victory).toBe('hp')

    // 一条动作 = 一个日志条目、两笔目标效果
    const actives = result.log.filter((entry) => entry.sourceKind === 'active')
    expect(actives).toHaveLength(1)
    expect(actives[0]?.effects).toHaveLength(2)

    // 末帧两方致死事件都在
    expect(eventsOf(result, 'on_player_damaged')).toHaveLength(2)
    const last = result.frames.at(-1)
    expect(last?.finished).toBe(true)
    expect(last?.winner).toBe(1)
    expect(result.state.draw).toBe(true)
  })

  it('② 同组两条动作：第一条致死后立即结局，第二条与已入队触发器都不执行', () => {
    const finisher = card('finisher', {
      stats: { atk: 100 },
      cooldown: 100,
      abilities: [
        active([
          { do: 'deal_damage', target: 'enemy_player', amount: { ref: 'self.atk' } },
          { do: 'deal_damage', target: 'all_players', amount: { ref: 'self.atk' } },
        ]),
      ],
    })
    // B 的被动：受到伤害时给自己回 5 血 —— 若判胜后仍执行，B 会从 0 回到 5
    const healer = card('healer', {
      abilities: [passive('on_player_damaged', [{ do: 'heal_player', target: 'own_player', amount: 5 }])],
    })
    const result = battle([finisher], [healer], { hpA: 10, maxHpA: 10, hpB: 10, maxHpB: 10 })

    expect(hpOf(result, 1)).toBe(10) // 第二条动作（打 all_players）没有执行
    expect(hpOf(result, 2)).toBe(0) // 被第二条动作 / 被杀后回血的影响都没有
    expect(result.victory).toBe('hp')
    expect(result.state.draw).toBe(false)

    const actives = result.log.filter((entry) => entry.sourceKind === 'active')
    expect(actives).toHaveLength(1)
    expect(actives[0]?.effects).toHaveLength(1) // 只有第一笔（打 B）
    expect(actives[0]?.effects[0]?.targetSide).toBe(2)
  })

  it('③ 双方持续伤害同一 cs 致死：两方日志与回放事件齐全，同刻直接动作不执行', () => {
    const seeder = card('seeder', {
      abilities: [passive('battle_start', [{ do: 'gain_stat', target: 'all_players', stat: 'burn', amount: 10 }])],
    })
    // 若对局没结束，这张卡会在 100cs 打出一次 active —— 用它验证"判胜后不再记账"
    const striker = card('striker', {
      stats: { atk: 100 },
      cooldown: 100,
      abilities: [active([{ do: 'deal_damage', target: 'enemy_player', amount: { ref: 'self.atk' } }])],
    })
    const result = battle([seeder, striker], [card('dummy')], { hpA: 3, maxHpA: 3, hpB: 3, maxHpB: 3 })

    // 灼烧在 50cs 同时打死双方
    expect(result.state.timeCs).toBe(50)
    expect(hpOf(result, 1)).toBe(0)
    expect(hpOf(result, 2)).toBe(0)
    expect(result.victory).toBe('hp')
    expect(result.state.draw).toBe(true)
    expect(result.state.winner).toBe(1)

    // 两方的跳伤事件与伤害事件都在
    expect(eventsOf(result, 'on_burn_tick')).toHaveLength(2)
    expect(eventsOf(result, 'on_player_damaged')).toHaveLength(2)
    const last = result.frames.at(-1)
    expect(last?.finished).toBe(true)
    expect(last?.timeCs).toBe(50)
    expect(last?.events.some((event) => event.event === 'on_burn_tick')).toBe(true)

    // 同刻（100cs 才会满条）的直接动作没有执行
    expect(result.log.some((entry) => entry.sourceKind === 'active')).toBe(false)
  })

  it('④ 持续伤害与再生同一 cs：灼烧把血量打到 0，同批再生把批末抬回 > 0，对局继续', () => {
    // 开局同时挂上灼烧 10 层与再生 10 层：
    // 50cs 灼烧跳 10 点（18 → 8）；100cs 灼烧跳 8 点（8 → 0）、同批再生回 10 点（0 → 10）。
    const caster = card('caster', {
      abilities: [
        passive('battle_start', [
          { do: 'gain_stat', target: 'own_player', stat: 'burn', amount: 10 },
          { do: 'gain_stat', target: 'own_player', stat: 'regen', amount: 10 },
        ]),
      ],
    })
    const result = battle([caster], [card('dummy')], { hpA: 18, maxHpA: 18, hpB: 300, maxHpB: 300 })

    const burnAt100 = result.log.find(
      (entry) => entry.cs === 100 && entry.effects.some((effect) => effect.dots?.includes('burn')),
    )
    const regenAt100 = result.log.find(
      (entry) => entry.cs === 100 && entry.effects.some((effect) => effect.dots?.includes('regen')),
    )
    expect(burnAt100).toBeDefined()
    expect(regenAt100).toBeDefined()
    expect(burnAt100?.effects[0]?.hpAfter).toBe(0) // 暂时归零
    expect(regenAt100?.effects[0]?.hpAfter).toBe(10) // 批末 > 0

    // 100cs 的窗口帧没有被判死
    const frame100 = result.frames.find((frame) => frame.timeCs === 100)
    expect(frame100?.finished).toBe(false)
    expect(frame100?.players[0]?.hp).toBe(10)
  })

  it('⑤a 最后一刻仍无致死 ⇒ timeout', () => {
    const result = battle([card('idle')], [card('dummy')], { hpA: 300, maxHpA: 300, hpB: 300, maxHpB: 300 })

    expect(result.state.timeCs).toBe(18_000)
    expect(result.victory).toBe('timeout')
    expect(result.state.draw).toBe(true)
    expect(result.state.winner).toBe(1)
    expect(result.frames.at(-1)?.finished).toBe(true)
  })

  it('⑤b 最后一刻被灼烧致死 ⇒ 按血量结局 hp，不算超时', () => {
    const late = card('late', {
      cooldown: 17_950,
      abilities: [active([{ do: 'gain_stat', target: 'enemy_player', stat: 'burn', amount: 2 }])],
    })
    const result = battle([late], [card('dummy')], { hpA: 300, maxHpA: 300, hpB: 1, maxHpB: 1 })

    expect(result.state.timeCs).toBe(18_000)
    expect(hpOf(result, 2)).toBe(0)
    expect(result.victory).toBe('hp')
    expect(result.state.draw).toBe(false)
    expect(result.state.winner).toBe(1)
  })

  it('captureFrames 开关不影响终局与日志', () => {
    const finisher = card('finisher', {
      stats: { atk: 100 },
      cooldown: 100,
      abilities: [active([{ do: 'deal_damage', target: 'enemy_player', amount: { ref: 'self.atk' } }])],
    })
    const healer = card('healer', {
      abilities: [passive('on_player_damaged', [{ do: 'heal_player', target: 'own_player', amount: 5 }])],
    })
    const options: Partial<BattleOptions> = { hpA: 10, maxHpA: 10, hpB: 10, maxHpB: 10 }
    const withFrames = battle([finisher], [healer], { ...options, captureFrames: true })
    const withoutFrames = battle([finisher], [healer], { ...options, captureFrames: false })

    expect(withoutFrames.victory).toBe(withFrames.victory)
    expect(withoutFrames.state.winner).toBe(withFrames.state.winner)
    expect(hpOf(withoutFrames, 1)).toBe(hpOf(withFrames, 1))
    expect(hpOf(withoutFrames, 2)).toBe(hpOf(withFrames, 2))
    expect(withoutFrames.log.length).toBe(withFrames.log.length)
  })
})
