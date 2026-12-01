// 选择器的候选池 / destroyed 三态（只测这一条契约，不覆盖排序与 filter）
import { describe, expect, it } from 'vitest'
import { selectTargets, type SelectContext } from './selectors.ts'
import { createBattleState } from './state.ts'
import type { BattleState, BoardCard, Card } from './types.ts'

/** 造一张只关心 id 的卡 */
function cardOf(id: string): Card {
  return { id, name: id, version: 1, size: 'small', cooldown: 300, rarity: 'common', stats: { atk: 1 } }
}

/** A 方两张卡（slot 1 / 2），B 方空场 */
function stateOf(): BattleState {
  return createBattleState({
    seed: 42,
    playerAName: 'A',
    playerBName: 'B',
    boardA: [
      { card: cardOf('a'), slot: 1 },
      { card: cardOf('b'), slot: 2 },
    ],
    boardB: [],
  })
}

/** 取 A 方第 2 张卡（测试装配错误时直接抛出，避免 `!`） */
function secondCardOf(state: BattleState): BoardCard {
  const target = state.players[1].board[1]
  if (target === undefined) throw new Error('测试装配错误：A 方应有第 2 张卡')
  return target
}

function contextOf(state: BattleState): SelectContext {
  return {
    state,
    rng: state.rng,
    self: null,
    tick: 0,
    side: 1,
    vars: {},
    ownPlayer: state.players[1],
    enemyPlayer: state.players[2],
  }
}

function idsOf(cards: readonly BoardCard[]): string[] {
  return cards.map((boardCard) => boardCard.card.id)
}

describe('选择器 destroyed 三态（候选池必须含失效卡）', () => {
  it('缺省 exclude：只返回未失效的卡', () => {
    const state = stateOf()
    secondCardOf(state).destroyed = true
    const selection = selectTargets({ side: 'own' }, contextOf(state))
    expect(idsOf(selection.cards)).toEqual(['a'])
  })

  it('destroyed: only：只返回失效卡（旧实现恒为空）', () => {
    const state = stateOf()
    secondCardOf(state).destroyed = true
    const selection = selectTargets({ side: 'own', destroyed: 'only' }, contextOf(state))
    expect(idsOf(selection.cards)).toEqual(['b'])
  })

  it('destroyed: include：返回全部（含失效）', () => {
    const state = stateOf()
    secondCardOf(state).destroyed = true
    const selection = selectTargets({ side: 'own', destroyed: 'include' }, contextOf(state))
    expect(idsOf(selection.cards)).toEqual(['a', 'b'])
  })
})
