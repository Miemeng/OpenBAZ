// 弹药费用（§LC.2 / 第 109 组）的单元 / 端到端测试
//
// RW 2026-12-05 定稿的口径：
//  - `stats.ammo` = 初始弹量；顶层可选 `ammoCost`（非负整数，缺省 0）；
//  - 整次行动只扣一次费（`multicast` 各轮共享），首个通过条件、真正结算的轮次扣；
//  - 余额不足 ⇒ 整次行动跳过，行动条**保持满条**等补弹；
//  - 费用结算写一条结构化记录，帧快照带实例余量。

import { describe, expect, it } from 'vitest'
import { actionPeriodCs } from './state.ts'
import { runBattle } from './tick.ts'
import type { Ability, BattleOptions, Card } from './types.ts'

function cardOf(
  id: string,
  stats: Readonly<Record<string, number>>,
  cooldown: number,
  abilities: readonly Ability[] = [],
  ammoCost?: number,
  multicast?: number,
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
    ...(ammoCost === undefined ? {} : { ammoCost }),
    ...(multicast === undefined ? {} : { multicast }),
  }
}

function strike(): Ability {
  return {
    id: 1,
    kind: 'active',
    actions: [{ do: 'deal_damage', target: 'enemy_player', amount: { ref: 'self.atk' } }],
  }
}

function battle(boardA: BattleOptions['boardA'], boardB: BattleOptions['boardB'] = []) {
  return runBattle({
    seed: 7,
    playerAName: 'A',
    playerBName: 'B',
    boardA,
    boardB,
    captureFrames: true,
  })
}

describe('弹药费用', () => {
  it('一次行动的 multicast 各轮共享同一笔费用', () => {
    const shooter = cardOf('shooter', { atk: 5, ammo: 3 }, 100, [strike()], 2, 2)
    const result = battle([{ card: shooter, slot: 1 }])

    // 3 发弹药只够一次行动（费用 2），之后满条等补弹
    expect(result.state.players[2].hp).toBe(290)
    expect(result.state.players[1].board[0]?.ammo).toBe(1)
  })

  it.each([0, 1])('三连发的第三轮单独触发 everyN，费用为 %i', (ammoCost) => {
    const shield: Ability = {
      id: 2,
      kind: 'active',
      everyN: 3,
      actions: [{ do: 'shield', target: 'own_player', amount: 9 }],
    }
    const shooter = cardOf('shooter', { atk: 5, ammo: 1 }, 100, [strike(), shield], ammoCost, 3)
    const result = battle([{ card: shooter, slot: 1 }])
    const shots = result.log.filter((entry) => entry.sourceKind === 'active').slice(0, 3)
    expect(shots.map((entry) => entry.effects.map((effect) => effect.kind))).toEqual([
      ['damage'], ['damage'], ['damage', 'shield'],
    ])
    expect(shots.map((entry) => entry.ammoSpent)).toEqual([ammoCost > 0 ? ammoCost : undefined, undefined, undefined])
    expect(result.frames.find((frame) => frame.timeCs === 140)?.cards[0]?.actionCount).toBe(3)
  })

  it('每轮重判主动条件，先空过的轮次不扣弹也不推进 everyN', () => {
    const gatedStrike: Ability = {
      ...strike(),
      condition: { cmp: 'eq', left: { ref: 'self.cnt' }, right: 1 },
      actions: [...strike().actions, { do: 'gain_stat', target: 'self', stat: 'cnt', amount: 1 }],
    }
    const bonus: Ability = {
      id: 2,
      kind: 'active',
      everyN: 2,
      actions: [{ do: 'shield', target: 'own_player', amount: 9 }],
    }
    const unlock: Ability = {
      id: 1,
      kind: 'active',
      actions: [{ do: 'gain_stat', target: 'adjacent_left_self', stat: 'cnt', amount: 1 }],
    }
    const shooter = cardOf('shooter', { atk: 5, ammo: 1, cnt: 0 }, 100, [gatedStrike, bonus], 1, 3)
    const support = cardOf('support', {}, 110, [unlock])
    const result = battle([{ card: shooter, slot: 1 }, { card: support, slot: 2 }])
    const shots = result.log.filter((entry) => entry.actor === '1-shooter-1')
    expect(shots.map((entry) => [entry.cs, entry.ammoSpent])).toEqual([[120, 1]])
    expect(result.state.players[1].board[0]?.actionCount).toBe(1)
    expect(result.state.players[1].shield).toBe(0)
    expect(result.frames.flatMap((frame) => frame.events)
      .filter((event) => event.event === 'after_action' && event.instanceId === '1-shooter-1')
      .map((event) => event.cs)).toEqual([120])
  })

  it('弹药不足时满条等待，不会低弹量强行出手', () => {
    const shooter = cardOf('shooter', { atk: 5, ammo: 1 }, 100, [strike()], 2)
    const result = battle([{ card: shooter, slot: 1 }])

    expect(result.state.players[2].hp).toBe(300)
    const boardCard = result.state.players[1].board[0]
    if (boardCard === undefined) throw new Error('测试装配错误：卡不在场上')
    expect(boardCard.ammo).toBe(1)
    expect(boardCard.gaugeCs).toBeGreaterThanOrEqual(actionPeriodCs(boardCard))
  })

  it('补弹后重新行动（gain_stat 给弹药是普通增减）', () => {
    const reload: Ability = {
      id: 2,
      kind: 'passive',
      trigger: { event: 'battle_start' },
      actions: [{ do: 'gain_stat', target: { from: 'self' }, stat: 'ammo', amount: 2 }],
    }
    const shooter = cardOf('shooter', { atk: 5, ammo: 0 }, 100, [strike(), reload], 1)
    const result = battle([{ card: shooter, slot: 1 }])

    // 开局补 2 发 ⇒ 能打两次（每次 1 发），第三次满条等补弹
    expect(result.state.players[2].hp).toBe(290)
    expect(result.state.players[1].board[0]?.ammo).toBe(0)
  })

  it('同方两张卡的弹药互不影响', () => {
    const loaded = cardOf('loaded', { atk: 5, ammo: 1 }, 100, [strike()], 1)
    const empty = cardOf('empty', { atk: 5, ammo: 0 }, 100, [strike()], 1)
    const result = battle([
      { card: loaded, slot: 1 },
      { card: empty, slot: 2 },
    ])

    expect(result.state.players[2].hp).toBe(295)
    expect(result.state.players[1].board.find((boardCard) => boardCard.slot === 1)?.ammo).toBe(0)
    expect(result.state.players[1].board.find((boardCard) => boardCard.slot === 2)?.ammo).toBe(0)
  })

  it('帧快照带实际余量（未配置弹药时省略该字段）', () => {
    const shooter = cardOf('shooter', { atk: 5, ammo: 2 }, 100, [strike()], 1)
    const plain = cardOf('plain', { atk: 1 }, 100)
    const result = battle([
      { card: shooter, slot: 1 },
      { card: plain, slot: 2 },
    ])

    const last = result.frames[result.frames.length - 1]
    const shooterFrame = last?.cards.find((card) => card.instanceId === '1-shooter-1')
    const plainFrame = last?.cards.find((card) => card.instanceId === '1-plain-1')
    expect(shooterFrame?.ammo).toBe(0)
    expect(plainFrame === undefined ? undefined : plainFrame.ammo).toBeUndefined()
  })

  it('结余不足的第二次行动被整体跳过，日志不产出这一轮效果', () => {
    const shooter = cardOf('shooter', { atk: 5, ammo: 3 }, 100, [strike()], 2, 2)
    const result = battle([{ card: shooter, slot: 1 }])

    // 只有第一次行动结算：2 轮 × 5 伤害
    expect(result.state.players[2].hp).toBe(290)
    const ammoSpent = result.log.filter((entry) => entry.ammoSpent !== undefined)
    expect(ammoSpent).toHaveLength(1)
    expect(ammoSpent[0]?.ammoSpent).toBe(2)
  })

  it('等弹期间行动条夹在满条，不会在补弹后补跑多轮', () => {
    const shooter = cardOf('shooter', { atk: 5, ammo: 1 }, 100, [strike()], 2)
    const result = battle([{ card: shooter, slot: 1 }])
    const boardCard = result.state.players[1].board[0]
    if (boardCard === undefined) throw new Error('测试装配错误：卡不在场上')

    // 18000cs 全程欠费：条应始终停在满条，而不是累积到十几秒
    expect(boardCard.gaugeCs).toBe(actionPeriodCs(boardCard, result.state))
    expect(result.state.players[2].hp).toBe(300)
  })

  it('开局充能产生多次满条，缺弹取消后只留一次有效出手', () => {
    // 3 秒充能撞上只有 1 发：只应有一次有效出手；
    // 取消的行动不推进序号 ⇒ `everyN: 2` 的额外 9 点在整场里一次都不该触发。
    const charge: Ability = {
      id: 2,
      kind: 'passive',
      trigger: { event: 'battle_start' },
      actions: [{ do: 'charge', target: { from: 'self' }, seconds: 3 }],
    }
    const bonus: Ability = {
      id: 3,
      kind: 'active',
      everyN: 2,
      actions: [{ do: 'deal_damage', target: 'enemy_player', amount: 9 }],
    }
    const shooter = cardOf('shooter', { atk: 5, ammo: 1 }, 100, [strike(), bonus, charge], 1)
    const result = battle([{ card: shooter, slot: 1 }])
    const boardCard = result.state.players[1].board[0]
    if (boardCard === undefined) throw new Error('测试装配错误：卡不在场上')

    expect(result.state.players[2].hp).toBe(295)
    expect(boardCard.actionCount).toBe(1)
    expect(boardCard.ammo).toBe(0)
  })
})
