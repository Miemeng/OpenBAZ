/**
 * 濒死窗口（第 102 组 / AP.5–6）：`on_player_lethal` + `immediate: true` 的同步复活。
 *
 * 只验证行为：谁被救回来、救了几次、条件不满足是否消耗、没有来源时是否照常终局。
 */
import { describe, expect, it } from 'vitest'

import { runBattle, type BattleResult } from './tick.ts'
import type { Ability, ActionSpec, BattleOptions, Card, FrameEvent } from './types.ts'

function card(id: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    name: id,
    version: 1,
    cooldown: -1,
    size: 'small',
    rarity: 'bronze',
    stats: { atk: 1 },
    abilities: [],
    ...overrides,
  }
}

function strike(): Ability {
  const action: ActionSpec = {
    do: 'deal_damage',
    target: 'enemy_player',
    amount: { ref: 'self.atk' },
  }
  return { id: 1, kind: 'active', actions: [action] }
}

function reviver(id: number, heal: number, extra: Partial<Ability> = {}): Ability {
  return {
    id,
    kind: 'passive',
    trigger: { event: 'on_player_lethal', immediate: true },
    actions: [{ do: 'heal_player', amount: heal }],
    ...extra,
  }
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

function eventsOf(result: BattleResult, word: string): FrameEvent[] {
  return result.frames.flatMap((frame) => frame.events).filter((event) => event.event === word)
}

describe('濒死窗口（AP.5）', () => {
  it('致命伤害后立即复活，复活来源只耗一次，第二次致死照常终局', () => {
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('reviver', { abilities: [reviver(1, 300)] })],
      { hpB: 10, maxHpB: 300 },
    )

    // 100cs 第一击：B 10 → 0 → 复活回 300；200cs 第二击：来源已耗，B 真的阵亡。
    expect(result.victory).toBe('hp')
    expect(result.state.winner).toBe(1)
    expect(eventsOf(result, 'on_player_lethal')).toHaveLength(2)
    expect(eventsOf(result, 'on_player_revived')).toHaveLength(1)
    expect(eventsOf(result, 'on_player_revived')[0]?.amount).toBe(300)
  })

  it('持续伤害致死同样开窗（同 cs 批末判胜之前）', () => {
    const burn = card('arson', {
      abilities: [
        {
          id: 1,
          kind: 'passive',
          trigger: { event: 'battle_start' },
          actions: [{ do: 'gain_stat', target: 'enemy_player', stat: 'burn', amount: 5 }],
        },
      ],
    })
    const result = battle(
      [card('reviver', { abilities: [reviver(1, 3)] })],
      [burn],
      { hpA: 3, maxHpA: 300 },
    )

    const revived = eventsOf(result, 'on_player_revived')
    expect(revived).toHaveLength(1)
    expect(revived[0]?.cs).toBe(50)
    // 第二次 50cs 灼烧（层数被净化的部分不足以抵消）再次致死，来源已耗 ⇒ 真正终局。
    expect(result.victory).toBe('hp')
    expect(result.state.winner).toBe(2)
  })

  it('没有任何濒死来源时照常终局', () => {
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('dummy')],
      { hpB: 10, maxHpB: 300 },
    )
    expect(result.victory).toBe('hp')
    expect(eventsOf(result, 'on_player_revived')).toHaveLength(0)
  })

  it('同一窗口多个来源全部执行并全部消耗', () => {
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('reviver', { abilities: [reviver(1, 5), reviver(2, 5)] })],
      { hpB: 10, maxHpB: 300 },
    )

    // 第一击：0 → 5（来源 1 记为复活）→ 10（来源 2 补血）；两者都已耗。
    expect(eventsOf(result, 'on_player_revived')).toHaveLength(1)
    expect(eventsOf(result, 'on_player_lethal')).toHaveLength(2)
    expect(result.victory).toBe('hp')
  })

  it('条件不满足 ⇒ 不执行也不消耗', () => {
    const guarded = reviver(1, 300, {
      condition: { cmp: 'gt', left: { ref: 'self.atk' }, right: 999 },
    })
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('reviver', { abilities: [guarded] })],
      { hpB: 10, maxHpB: 300 },
    )
    expect(eventsOf(result, 'on_player_revived')).toHaveLength(0)
    expect(result.state.winner).toBe(1)
  })

  it('没写 immediate 的 on_player_lethal 不进入濒死窗口', () => {
    const lazy = reviver(1, 300)
    const withoutImmediate: Ability = { ...lazy, trigger: { event: 'on_player_lethal' } }
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('reviver', { abilities: [withoutImmediate] })],
      { hpB: 10, maxHpB: 300 },
    )
    expect(eventsOf(result, 'on_player_revived')).toHaveLength(0)
    expect(result.state.winner).toBe(1)
  })

  // —— 第 102 组补验（AQ-102）——
  it('濒死技能只在同步窗口执行一次，复活后不会经普通队列再触发（AQ-102.1）', () => {
    const skill = {
      id: 'lethal_skill',
      name: '濒死技能',
      version: 1,
      rarity: 'bronze',
      trigger: { event: 'on_player_lethal' as const, immediate: true },
      stats: {},
      actions: [{ do: 'heal_player' as const, amount: 5 }],
    }
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('reviver')],
      { hpB: 10, maxHpB: 300, skillsB: [skill] },
    )

    // 同一处理点里重复治疗也算重复执行，直接校验治疗事件的次数。
    expect(eventsOf(result, 'on_player_revived')).toHaveLength(1)
    expect(eventsOf(result, 'on_player_healed')).toMatchObject([{ cs: 100, playerId: 2, amount: 5 }])
  })

  it('事件玩家可作为玩家引用被条件读取，回放事件带 playerId（AQ-102.2）', () => {
    const onLethal = reviver(1, 100, {
      condition: { cmp: 'eq', left: { var: 'player.hp' }, right: 0 },
    })
    const onRevived: Ability = {
      id: 2,
      kind: 'passive',
      trigger: { event: 'on_player_revived' },
      condition: { cmp: 'gt', left: { var: 'player.hp_pct' }, right: 0 },
      actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
    }
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [strike()] })],
      [card('reviver', { abilities: [onLethal, onRevived] })],
      { hpB: 10, maxHpB: 300 },
    )

    expect(eventsOf(result, 'on_player_lethal')[0]).toMatchObject({ cs: 100, playerId: 2 })
    expect(eventsOf(result, 'on_player_revived')).toMatchObject([{ cs: 100, playerId: 2, amount: 100 }])
    // 条件读到 `player.hp_pct > 0` 才回血；引用解析失败会抛错、这条事件不会出现。
    expect(eventsOf(result, 'on_player_healed').length).toBeGreaterThanOrEqual(2)
  })

  it.each([
    { label: '单方', target: 'enemy_player', revivedPlayers: [2] },
    { label: '双方', target: 'all_players', revivedPlayers: [1, 2] },
  ])('$label复活后，已入队的独立动作继续结算（AQ-102.3）', ({ target, revivedPlayers }) => {
    const lethalStrike: Ability = {
      id: 1,
      kind: 'active',
      priority: 10,
      actions: [
        { do: 'deal_damage', target, amount: { ref: 'self.atk' } },
        { do: 'shield', target: 'own_player', amount: 7 },
      ],
    }
    const guard: Ability = {
      id: 2,
      kind: 'active',
      priority: 5,
      actions: [{ do: 'shield', target: 'own_player', amount: 3 }],
    }
    const result = battle(
      [card('attacker', { cooldown: 1, stats: { atk: 300 }, abilities: [lethalStrike, reviver(2, 100)] })],
      [card('guard', { cooldown: 1, abilities: [guard, reviver(1, 100)] })],
      { hpA: 50, maxHpA: 300, hpB: 50, maxHpB: 300 },
    )

    // 两张卡在 100cs 同时入队。高优先级伤害先结算，复活结束后守卫才执行；致死动作组自身剩余项不会续跑。
    const relevantEvents = result.frames.flatMap((frame) => frame.events)
      .filter((event) => event.event === 'on_player_revived' || event.event === 'on_shield_gained')
    expect(relevantEvents).toMatchObject([
      ...revivedPlayers.map((playerId) => ({ cs: 100, event: 'on_player_revived', playerId, amount: 100 })),
      { cs: 100, event: 'on_shield_gained', playerId: 2, amount: 3 },
    ])
  })
})
