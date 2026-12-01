// 持续效果结算口径测试

// 这一组测试钉住五条口径（改 advanceDots / healPlayerState 之前先读它们）：
//   ① **相位 = 全局 cs 网格**：灼烧 50cs、剧毒 / 再生 100cs（= 每 5 个触发帧的末尾），与施加时刻无关；
//   ② **合并粒度 = 玩家 × 种类**：同种多个实例合成一次结算；
//   ③ **剧毒 + 再生合并为一次净值结算**：先毒后再生，净值为负扣血（无视护盾）、为正回血、为 0 仍算一次；
//   ④ **再生跳不净化**：回血不按 0.05 削减灼烧 / 剧毒层数（那是 heal_player 原语的口径）；
//   ⑤ **heal_player 的净化按声明治疗量算**：预算 = 0.05 × 声明治疗量，灼烧 / 剧毒各自聚合后各扣一次，
//      满血（实际恢复量 0）也照常净化。
import { describe, expect, it } from 'vitest'
import { advanceDots, applyAction, applyDot } from './primitives.ts'
import { createBattleState } from './state.ts'
import { runBattle } from './tick.ts'
import type { EvalContext } from './expr.ts'
import type { ActionEffect, BattleState, BoardCard, Card, PlayerState } from './types.ts'

/** 空盘对局的最小状态（只用来直接调 advanceDots） */
function setup(): { state: BattleState; player: PlayerState } {
  const state = createBattleState({ seed: 1, playerAName: 'A', playerBName: 'B', boardA: [], boardB: [] })
  const player = state.players[1]
  player.hp = 200
  player.maxHp = 300
  return { state, player }
}

/** 直接结算原语用的求值上下文（`self` = 动作来源卡，无来源卡时为 null） */
function evalContextOf(state: BattleState, self: BoardCard | null = null): EvalContext {
  return {
    state,
    rng: state.rng,
    self,
    tick: 0,
    side: 1,
    vars: {},
    ownPlayer: state.players[1],
    enemyPlayer: state.players[2],
  }
}

/** 结算一次 `heal_player`（玩家 1 自疗），返回该次观测结果 */
function healAction(state: BattleState, amount: number): ActionEffect {
  const effect = applyAction(state, { do: 'heal_player', target: 'own_player', amount }, evalContextOf(state))[0]
  if (effect === undefined) throw new Error('测试装配错误：heal_player 未产出观测结果')
  return effect
}

/** 该玩家某一种持续效果的**实例层数之和**（不含光环） */
function dotStacksOf(player: PlayerState, kind: 'burn' | 'poison'): number {
  let total = 0
  for (const dot of player.dots) {
    if (dot.kind === kind) total += dot.stacks
  }
  return total
}

describe('持续效果结算相位（全局 cs 网格）', () => {
  it('灼烧只在 50cs 的整数倍结算，与施加时刻无关', () => {
    const { state, player } = setup()
    applyDot(player, 'burn', 5, 'src')

    state.timeCs = 40
    expect(advanceDots(state, player)).toHaveLength(0)

    state.timeCs = 50
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(1)
    expect(effects[0]?.dots).toEqual(['burn'])
    expect(effects[0]?.burnStacks).toBe(5) // 结算前读数
    expect(effects[0]?.amount).toBe(5)
    expect(player.dots[0]?.stacks).toBeCloseTo(4) // 跳变后逐实例 ×0.8

    state.timeCs = 99 // 99 不是 50 的整数倍 ⇒ 不结算
    expect(advanceDots(state, player)).toHaveLength(0)
  })

  it('剧毒 / 再生只在 100cs 的整数倍结算（= 每 5 个触发帧的末尾）', () => {
    const { state, player } = setup()
    applyDot(player, 'poison', 4, 'src')

    state.timeCs = 80
    expect(advanceDots(state, player)).toHaveLength(0)

    state.timeCs = 100
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(1)
    expect(effects[0]?.dots).toEqual(['poison'])
    expect(effects[0]?.poisonStacks).toBe(4)
    expect(effects[0]?.amount).toBe(4)
  })

  it('同一玩家同种类的多个实例合并成一次结算', () => {
    const { state, player } = setup()
    applyDot(player, 'poison', 2, 'a')
    applyDot(player, 'poison', 3, 'b')

    state.timeCs = 100
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(1)
    expect(effects[0]?.poisonStacks).toBe(5)
    expect(effects[0]?.amount).toBe(5)
  })
})

describe('剧毒 / 再生净值结算（先毒后再生）', () => {
  it('净值为负 ⇒ 一次扣血，且无视护盾', () => {
    const { state, player } = setup()
    player.shield = 100
    applyDot(player, 'poison', 5, 'a')
    applyDot(player, 'regen', 3, 'b')

    state.timeCs = 100
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(1)
    expect(effects[0]?.dots).toEqual(['poison', 'regen'])
    expect(effects[0]?.kind).toBe('damage')
    expect(effects[0]?.amount).toBe(2) // 5 - 3
    expect(effects[0]?.absorbed).toBe(0) // 剧毒无视护盾
    expect(player.shield).toBe(100)
    expect(player.hp).toBe(198)
  })

  it('净值为正 ⇒ 一次回血', () => {
    const { state, player } = setup()
    applyDot(player, 'poison', 3, 'a')
    applyDot(player, 'regen', 5, 'b')

    state.timeCs = 100
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(1)
    expect(effects[0]?.kind).toBe('heal')
    expect(effects[0]?.amount).toBe(2) // 5 - 3
    expect(player.hp).toBe(202)
  })

  it('净值为 0 ⇒ 血量不变，但仍算一次结算', () => {
    const { state, player } = setup()
    applyDot(player, 'poison', 4, 'a')
    applyDot(player, 'regen', 4, 'b')

    state.timeCs = 100
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(1)
    expect(effects[0]?.kind).toBe('heal')
    expect(effects[0]?.amount).toBe(0)
    expect(player.hp).toBe(200)
  })

  it('maxHp 截断按**净值**算（不是"先按再生回满、再按剧毒扣"）', () => {
    const { state, player } = setup()
    player.hp = 299 // 只差 1 点满血
    applyDot(player, 'poison', 5, 'a')
    applyDot(player, 'regen', 3, 'b')

    state.timeCs = 100
    const effects = advanceDots(state, player)
    // 净值 = 3 - 5 = -2 ⇒ 直接扣 2 点；若先回血（最多 1 点）再扣 5 点，结果会是 295
    expect(effects[0]?.kind).toBe('damage')
    expect(effects[0]?.amount).toBe(2)
    expect(player.hp).toBe(297)
  })

  it('再生跳不净化：回血不削减灼烧层数（只按自己的 ×0.8 衰减）', () => {
    const { state, player } = setup()
    applyDot(player, 'burn', 20, 'a')
    applyDot(player, 'regen', 10, 'b')

    state.timeCs = 100 // 灼烧（50 的倍数）与再生（100 的倍数）同时到点
    const effects = advanceDots(state, player)
    expect(effects).toHaveLength(2)
    expect(effects[0]?.dots).toEqual(['burn'])
    expect(effects[1]?.dots).toEqual(['regen'])
    expect(effects[1]?.amount).toBe(10)
    // 20 × 0.8 = 16；若走了净化（10 × 0.05 = 0.5）会是 15.5
    expect(player.dots[0]?.stacks).toBeCloseTo(16)
  })
})

describe('毒 / 再生同时跳（每 5 个触发帧的末尾）', () => {
  it('同一玩家身上的毒与再生落在同一个 cs，且该 cs 是整秒', () => {
    const selfDotter: Card = {
      id: 'selfDotter',
      name: 'selfDotter',
      version: 1,
      size: 'small',
      cooldown: 300,
      rarity: 'common',
      stats: { atk: 1, poison: 3, regen: 5 },
      abilities: [
        {
          id: 1,
          kind: 'active',
          actions: [
            { do: 'gain_stat', stat: 'poison', amount: { ref: 'self.poison' }, target: 'own_player' },
            { do: 'gain_stat', stat: 'regen', amount: { ref: 'self.regen' }, target: 'own_player' },
          ],
        },
      ],
    }

    const result = runBattle({
      seed: 42,
      playerAName: 'A',
      playerBName: 'B',
      boardA: [{ card: selfDotter, slot: 1 }],
      boardB: [],
      captureFrames: true,
      hpB: 5000,
      maxHpB: 5000,
    })
    const events = result.frames.flatMap((frame) => frame.events)
    const poisonCs = events
      .filter((entry) => entry.event === 'on_poison_tick' && entry.playerId === 1)
      .map((entry) => entry.cs)
    const regenCs = events
      .filter((entry) => entry.event === 'on_regen_tick' && entry.playerId === 1)
      .map((entry) => entry.cs)

    expect(poisonCs.length).toBeGreaterThan(0)
    expect(regenCs).toEqual(poisonCs) // 同时跳
    for (const cs of poisonCs) expect(cs % 100).toBe(0) // 落在整秒（第 5 个触发帧的末尾）
  })
})

describe('治疗净化口径（heal_player）', () => {
  it('多实例聚合：同一玩家的两个灼烧实例共用一个预算，按比例缩放', () => {
    const { state, player } = setup()
    applyDot(player, 'burn', 10, 'a')
    applyDot(player, 'burn', 10, 'b')

    // 预算 = 声明治疗量 40 × 0.05 = 2 层：逐实例各扣 2 会让总层数掉到 16，聚合后只清 2 层
    const effect = healAction(state, 40)
    expect(effect.cleansedBurn).toBeCloseTo(2, 6)
    expect(player.hp).toBe(240)
    expect(dotStacksOf(player, 'burn')).toBeCloseTo(18, 6)
  })

  it('满血也净化：预算按声明治疗量算，与实际恢复量无关', () => {
    const { state, player } = setup()
    player.hp = player.maxHp
    applyDot(player, 'burn', 20, 'a')

    const effect = healAction(state, 40)
    expect(effect.amount).toBe(0) // 实际恢复量
    expect(player.hp).toBe(player.maxHp)
    expect(effect.cleansedBurn).toBeCloseTo(2, 6)
    expect(dotStacksOf(player, 'burn')).toBeCloseTo(18, 6)
  })

  it('预算超过池子：只清池子里的层数，不会出现负层数', () => {
    const { state, player } = setup()
    applyDot(player, 'burn', 3, 'a')

    const effect = healAction(state, 1000) // 预算 50 层远大于池子 3 层
    expect(effect.cleansedBurn).toBe(3)
    expect(player.dots).toHaveLength(0)
    expect(player.hp).toBe(300) // 实际恢复量受 maxHp 截断
  })

  it('灼烧与剧毒各用独立预算（互不挤占）', () => {
    const { state, player } = setup()
    applyDot(player, 'burn', 10, 'a')
    applyDot(player, 'poison', 10, 'b')

    const effect = healAction(state, 40) // 预算 2 层：两种各清 2
    expect(effect.cleansedBurn).toBeCloseTo(2, 6)
    expect(effect.cleansedPoison).toBeCloseTo(2, 6)
    expect(dotStacksOf(player, 'burn')).toBeCloseTo(8, 6)
    expect(dotStacksOf(player, 'poison')).toBeCloseTo(8, 6)
  })

  it('结算入口拒绝表达式算出的负治疗量：先记 error 再抛错，血量与层数都不动', () => {
    const card: Card = {
      id: 'negativeHealer',
      name: 'negativeHealer',
      version: 1,
      size: 'small',
      cooldown: 300,
      rarity: 'common',
      stats: { heal: -5 },
    }
    const state = createBattleState({
      seed: 1,
      playerAName: 'A',
      playerBName: 'B',
      boardA: [{ card, slot: 1 }],
      boardB: [],
    })
    const player = state.players[1]
    player.hp = 200
    player.maxHp = 300
    applyDot(player, 'burn', 4, 'src')
    const self = player.board[0]
    if (self === undefined) throw new Error('测试装配错误：A 方应有第 1 张卡')

    expect(() =>
      applyAction(
        state,
        { do: 'heal_player', target: 'own_player', amount: { ref: 'self.heal' } },
        evalContextOf(state, self),
      ),
    ).toThrow(/治疗量不能为负/)

    const negative = state.messages.filter((message) => message.code === 'heal.negative_amount')
    expect(negative).toHaveLength(1)
    expect(negative[0]?.level).toBe('error')
    expect(player.hp).toBe(200)
    expect(player.dots).toHaveLength(1)
    expect(dotStacksOf(player, 'burn')).toBe(4)
  })
})
