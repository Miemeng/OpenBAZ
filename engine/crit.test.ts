// 暴击机制（《审阅.md》§AM，AM.1–AM.10）的单元 / 端到端测试
//
// RW 2026-12-03 定稿的口径：
//  - 只有**主动行动**暴击；被动 / 技能永不暴击、也不消耗随机数；
//  - 暴击在**入栈时快照**率 / 倍率，结算期按目标懒掷骰（同一目标一次行动只掷一次）；
//  - 伤害 / 治疗 / 护盾 / 毒火层数都可暴击；加攻类数值、冰冻、充能等不可暴；
//  - 暴击后声明值 = 暴击前声明值 × (1 + critMultiplier)，缺省倍率 1（= 两倍）；
//  - 持续效果周期跳伤（burn / poison / regen）永不暴击；
//  - 独立时机词 `on_critical`，每个吃到倍率的目标一条，不带数值（数值由对应事件带）。

import { describe, expect, it } from 'vitest'
import { createBattleState } from './state.ts'
import {
  advanceDots,
  applyAction,
  applyDot,
  critSnapshotOf,
  DEFAULT_CRIT_MULTIPLIER,
} from './primitives.ts'
import { Rng } from './rng.ts'
import { runBattle } from './tick.ts'
import type { EvalContext } from './expr.ts'
import type { Ability, BattleState, BoardCard, Card, CritResolve, CritSnapshot } from './types.ts'

/** 造一张最小卡：尺寸 / 冷却 / 数值 / 效果都由参数给。 */
function cardOf(
  id: string,
  stats: Readonly<Record<string, number>>,
  cooldown: number,
  abilities: readonly Ability[] = [],
): Card {
  return {
    id,
    name: id,
    version: 1,
    size: 'small',
    cooldown,
    rarity: 'common',
    stats,
    abilities: [...abilities],
  }
}

/** 造一局：A 方一张卡（slot 1），B 方空场。 */
function stateWith(card: Card): { state: BattleState; self: BoardCard } {
  const state = createBattleState({
    seed: 7,
    playerAName: 'A',
    playerBName: 'B',
    boardA: [{ card, slot: 1 }],
    boardB: [],
  })
  const self = state.players[1].board[0]
  if (self === undefined) throw new Error('测试装配错误：A 方卡牌未上场')
  return { state, self }
}

/** 造一个携带暴击快照的求值上下文（模拟主动行动的结算期）。 */
function contextWith(
  state: BattleState,
  self: BoardCard,
  snapshot: CritSnapshot,
  shared?: CritResolve,
): { readonly context: EvalContext; readonly crit: CritResolve } {
  const crit: CritResolve = shared ?? { snapshot, outcomes: new Map(), hit: new Set() }
  return {
    crit,
    context: {
      state,
      rng: state.rng,
      self,
      tick: 0,
      side: 1,
      vars: {},
      crit,
      ownPlayer: state.players[1],
      enemyPlayer: state.players[2],
    },
  }
}

/** 不带快照的上下文（= 被动 / 技能 / 持续效果的口径）。 */
function plainContext(state: BattleState, self: BoardCard): EvalContext {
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

function deal(context: EvalContext, amount: number, target = 'enemy_player') {
  const effects = applyAction(context.state, { do: 'deal_damage', target, amount }, context)
  const first = effects[0]
  if (first === undefined) throw new Error('测试装配错误：没有效果')
  return { effects, effect: first }
}

describe('判定口径与随机序列', () => {
  it('没有暴击快照（被动 / 技能）永不暴击，也不消耗随机数', () => {
    const { state, self } = stateWith(cardOf('plain', { atk: 10, critChance: 100, critMultiplier: 1 }, 100))
    const before = state.rng.state
    const { effect } = deal(plainContext(state, self), 10)
    expect(effect.critical).toBe(false)
    expect(effect.declaredAmount).toBe(10)
    expect(effect.amount).toBe(10)
    expect(state.rng.state).toBe(before)
  })

  it('暴击率 0：不暴击，且不消耗随机数', () => {
    const { state, self } = stateWith(cardOf('zero', { atk: 10, critChance: 0 }, 100))
    const before = state.rng.state
    const { context } = contextWith(state, self, { chance: 0, multiplier: 1 })
    const { effect } = deal(context, 10)
    expect(effect.critical).toBe(false)
    expect(effect.declaredAmount).toBe(10)
    expect(state.rng.state).toBe(before)
  })

  it('暴击率 100：必暴击，随机数恰好消耗一次', () => {
    const { state, self } = stateWith(cardOf('sure', { atk: 10, critChance: 100, critMultiplier: 1 }, 100))
    const before = state.rng.state
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    const { effect } = deal(context, 10)
    expect(effect.critical).toBe(true)
    expect(effect.baseAmount).toBe(10)
    expect(effect.declaredAmount).toBe(20)
    expect(effect.amount).toBe(20)
    const replay = new Rng(before)
    replay.nextInt(10_000)
    expect(state.rng.state).toBe(replay.state)
  })

  it('暴击率超过 100：仍恒暴击（不钳上限）', () => {
    const { state, self } = stateWith(cardOf('over', { atk: 7, critChance: 250 }, 100))
    const { context } = contextWith(state, self, { chance: 250, multiplier: 1 })
    const { effect } = deal(context, 7)
    expect(effect.critical).toBe(true)
    expect(effect.declaredAmount).toBe(14)
  })

  it('非正伤害不抽签（0 / 负数都不暴击）', () => {
    const { state, self } = stateWith(cardOf('zero-dmg', { atk: 10, critChance: 100 }, 100))
    const before = state.rng.state
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    expect(deal(context, 0).effect.critical).toBe(false)
    expect(deal(context, -3).effect.critical).toBe(false)
    expect(state.rng.state).toBe(before)
  })

  it('同一目标在一次行动里只掷一次（多次结算共享结果）', () => {
    const { state, self } = stateWith(cardOf('shared', { atk: 10, critChance: 50 }, 100))
    const before = state.rng.state
    const { context } = contextWith(state, self, { chance: 50, multiplier: 1 })
    const first = deal(context, 10).effect
    const second = deal(context, 10).effect
    expect(first.critical).toBe(second.critical)
    expect(first.declaredAmount).toBe(second.declaredAmount)
    const replay = new Rng(before)
    replay.nextInt(10_000)
    expect(state.rng.state).toBe(replay.state)
  })

  it('不同目标各自掷骰（all_players 两次抽签）', () => {
    const { state, self } = stateWith(cardOf('both', { atk: 5, critChance: 100 }, 100))
    const before = state.rng.state
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    const { effects } = deal(context, 5, 'all_players')
    expect(effects).toHaveLength(2)
    expect(effects.every((effect) => effect.critical === true)).toBe(true)
    const replay = new Rng(before)
    replay.nextInt(10_000)
    replay.nextInt(10_000)
    expect(state.rng.state).toBe(replay.state)
  })

  it('未暴击也记录来源倍率（前端展示「暴伤」）', () => {
    const { state, self } = stateWith(cardOf('no-crit', { atk: 10, critMultiplier: 3 }, 100))
    const { context } = contextWith(state, self, { chance: 0, multiplier: 3 })
    const { effect } = deal(context, 10)
    expect(effect.critical).toBe(false)
    expect(effect.critMultiplier).toBe(3)
  })

  it('缺省倍率为 1（暴击 = 两倍）', () => {
    expect(DEFAULT_CRIT_MULTIPLIER).toBe(1)
    const { state, self } = stateWith(cardOf('default', { atk: 4, critChance: 100 }, 100))
    expect(critSnapshotOf(state, self)).toEqual({ chance: 100, multiplier: 1 })
  })
})

describe('结算：伤害 / 治疗 / 护盾 / 毒火层数', () => {
  it('暴击伤害先扣盾、再扣血，absorbed 计入', () => {
    const { state, self } = stateWith(cardOf('hit', { atk: 10, critChance: 100 }, 100))
    const target = state.players[2]
    target.hp = 100
    target.maxHp = 100
    target.shield = 5
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    const { effect } = deal(context, 10)
    expect(effect.declaredAmount).toBe(20)
    expect(effect.absorbed).toBe(5)
    expect(effect.amount).toBe(15)
    expect(target.hp).toBe(85)
  })

  it('治疗暴击：按暴击后的声明量回血', () => {
    const { state, self } = stateWith(cardOf('heal', { critChance: 100 }, 100))
    const own = state.players[1]
    own.hp = 50
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    const effects = applyAction(state, { do: 'heal_player', target: 'own_player', amount: 10 }, context)
    expect(effects[0]?.declaredAmount).toBe(20)
    expect(effects[0]?.amount).toBe(20)
    expect(own.hp).toBe(70)
  })

  it('护盾暴击：按暴击后的声明量加盾', () => {
    const { state, self } = stateWith(cardOf('shield', { critChance: 100 }, 100))
    const own = state.players[1]
    own.shield = 0
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    const effects = applyAction(state, { do: 'shield', target: 'own_player', amount: 5 }, context)
    expect(effects[0]?.declaredAmount).toBe(10)
    expect(own.shield).toBe(10)
  })

  it('毒火暴击 = 施加的层数暴击', () => {
    const { state, self } = stateWith(cardOf('dot', { critChance: 100 }, 100))
    const enemy = state.players[2]
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    applyAction(state, { do: 'gain_stat', target: 'enemy_player', stat: 'poison', amount: 2 }, context)
    const poison = enemy.dots.filter((dot) => dot.kind === 'poison').reduce((sum, dot) => sum + dot.stacks, 0)
    expect(poison).toBe(4)
  })

  it('加攻类数值不暴击（增益与卡牌属性都按原值）', () => {
    const { state, self } = stateWith(cardOf('buff', { critChance: 100 }, 100))
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    // 玩家侧非 DOT 数值（gain_stat 到玩家）属于既有缺口，不参与暴击；卡牌侧加攻按原值
    const cardBuff = applyAction(state, { do: 'gain_stat', target: 'self', stat: 'atk', amount: 3 }, context)
    expect(cardBuff[0]?.amount).toBe(3)
    expect(cardBuff[0]?.critical).toBeUndefined()
  })

  it('冰冻 / 充能不暴击', () => {
    const { state, self } = stateWith(cardOf('status', { critChance: 100 }, 100))
    const { context } = contextWith(state, self, { chance: 100, multiplier: 1 })
    const frozen = applyAction(state, { do: 'apply_status', target: 'self', status: 'freeze', duration: 1 }, context)
    expect(frozen[0]?.critical).toBeUndefined()
    expect(self.statuses.find((status) => status.kind === 'freeze')?.remainingCs).toBe(100)
    const charged = applyAction(state, { do: 'charge', target: 'self', amount: 1 }, context)
    expect(charged[0]?.critical).toBeUndefined()
  })
})

describe('持续效果豁免', () => {
  it('周期跳伤（burn）不参与暴击，也不消耗随机数', () => {
    const { state, self } = stateWith(cardOf('dot-tick', { critChance: 100 }, 100))
    const enemy = state.players[2]
    applyDot(enemy, 'burn', 3, 'test', 50)
    state.timeCs = 50
    const before = state.rng.state
    const effects = advanceDots(state, enemy)
    expect(effects[0]?.critical).toBeUndefined()
    expect(state.rng.state).toBe(before)
    expect(self).toBeDefined()
  })
})

describe('入栈快照', () => {
  it('快照定格：之后卡牌属性变化不回写快照', () => {
    const { state, self } = stateWith(cardOf('snap', { critChance: 40, critMultiplier: 2 }, 100))
    const snapshot = critSnapshotOf(state, self)
    expect(snapshot).toEqual({ chance: 40, multiplier: 2 })
    self.stats.push({ stat: 'critChance', amount: 60, source: 'test' })
    expect(critSnapshotOf(state, self).chance).toBe(100)
    expect(snapshot.chance).toBe(40)
  })

  it('multicast 的第二轮仍用第一轮入栈时的快照（中途涨率不生效）', () => {
    const card: Card = {
      ...cardOf('multi', { atk: 10, critChance: 0 }, 100, [
        {
          id: 1,
          kind: 'active',
          actions: [
            { do: 'gain_stat', target: 'self', stat: 'critChance', amount: 100 },
            { do: 'deal_damage', target: 'enemy_player', amount: 10 },
          ],
        },
      ]),
      multicast: 2,
    }
    const result = runBattle({
      seed: 7,
      playerAName: 'A',
      playerBName: 'B',
      boardA: [{ card, slot: 1 }],
      boardB: [],
      hpB: 100,
      captureFrames: true,
    })
    // 只看**第一次行动**的两条 multicast 结算（之后卡面暴率已被 gain_stat 抬高，属于下一次行动）
    const rounds = result.log.slice(0, 2)
    const damages = rounds.flatMap((entry) => entry.effects).filter((effect) => effect.kind === 'damage')
    expect(damages).toHaveLength(2)
    expect(damages.every((effect) => effect.critical === false)).toBe(true)
  })
})

describe('端到端：on_critical 广播', () => {
  const critCard = (chance: number): Card =>
    cardOf('e2e', { atk: 10, critChance: chance, critMultiplier: 1 }, 100, [
      {
        id: 1,
        kind: 'active',
        actions: [{ do: 'deal_damage', target: 'enemy_player', amount: 10 }],
      },
      {
        id: 2,
        kind: 'passive',
        trigger: { event: 'on_critical' },
        actions: [{ do: 'heal_player', target: 'own_player', amount: 1 }],
      },
    ])

  it('100% 暴击：on_player_damaged 带 critical，且同目标广播一条 on_critical（无 amount）', () => {
    const result = runBattle({
      seed: 7,
      playerAName: 'A',
      playerBName: 'B',
      boardA: [{ card: critCard(100), slot: 1 }],
      boardB: [],
      hpB: 10,
      captureFrames: true,
    })
    const events = result.frames.flatMap((frame) => frame.events)
    const damaged = events.find((event) => event.event === 'on_player_damaged')
    expect(damaged?.critical).toBe(true)
    const crit = events.find((event) => event.event === 'on_critical')
    expect(crit).toBeDefined()
    expect(crit?.amount).toBeUndefined()
    expect(crit?.targetKey).toBe('player:2')
  })

  it('0% 暴击：没有 on_critical', () => {
    const result = runBattle({
      seed: 7,
      playerAName: 'A',
      playerBName: 'B',
      boardA: [{ card: critCard(0), slot: 1 }],
      boardB: [],
      hpB: 10,
      captureFrames: true,
    })
    const events = result.frames.flatMap((frame) => frame.events)
    expect(events.some((event) => event.event === 'on_critical')).toBe(false)
  })
})
