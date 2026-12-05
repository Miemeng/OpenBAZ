// `runBattle` 入口几何校验（AK.8 = A）：非法摆盘不进入对局，直接抛 `Error`。
//
// 这批只钉"入口能不能拦住"：数组形状、卡对象 id、slot 整数与几何（越界 / 重叠）。
// 合法输入不应被误伤——空阵容仍合法（只是没有卡可行动）。
import { describe, expect, it } from 'vitest'
import { runBattle } from './tick.ts'
import type { BattleOptions, Card } from './types.ts'
import type { Placement } from './board.ts'

/** 造一张最小合法卡：只写测试关心的字段 */
function cardOf(id: string): Card {
  return {
    id,
    name: id,
    version: 1,
    size: 'small',
    cooldown: 300,
    rarity: 'common',
    stats: { atk: 1 },
  }
}

/** 造一份合法摆盘 */
function boardOf(...cards: readonly string[]): Placement[] {
  return cards.map((id, index) => ({ card: cardOf(id), slot: index + 1 }))
}

/** 以"故意写坏"的方式构造选项（类型层面合法、运行时非法） */
function optionsOf(boardA: unknown, boardB: unknown = boardOf()): BattleOptions {
  return {
    seed: 42,
    playerAName: 'A',
    playerBName: 'B',
    boardA: boardA as readonly Placement[],
    boardB: boardB as readonly Placement[],
  }
}

describe('runBattle 入口几何校验', () => {
  it('同一方 slot 重复 ⇒ 抛「摆盘不合法」并指出重叠', () => {
    const board = [
      { card: cardOf('a'), slot: 3 },
      { card: cardOf('b'), slot: 3 },
    ]
    expect(() => runBattle(optionsOf(board))).toThrow(/摆盘不合法/)
    expect(() => runBattle(optionsOf(board))).toThrow(/第 3 格重叠/)
  })

  it('slot < 1 ⇒ 抛「摆盘不合法」并指出越界', () => {
    const board = [{ card: cardOf('a'), slot: 0 }]
    expect(() => runBattle(optionsOf(board))).toThrow(/摆盘不合法/)
    expect(() => runBattle(optionsOf(board))).toThrow(/越界/)
  })

  it('boardA 不是数组 ⇒ 抛「boardA 必须是数组」', () => {
    expect(() => runBattle(optionsOf({ card: cardOf('a'), slot: 1 }))).toThrow(/boardA 必须是数组/)
  })

  it('卡对象缺少合法 id ⇒ 抛「缺少合法 id」', () => {
    const board = [{ card: { name: 'no-id' }, slot: 1 }]
    expect(() => runBattle(optionsOf(board))).toThrow(/boardA 里存在缺少合法 id 的卡牌/)
  })

  it('slot 不是整数 ⇒ 抛「slot 必须是整数」', () => {
    const board = [{ card: cardOf('a'), slot: 1.5 }]
    expect(() => runBattle(optionsOf(board))).toThrow(/slot 必须是整数/)
  })

  it('空阵容合法：照常开打并走到超时平局', () => {
    const result = runBattle(optionsOf([]))
    expect(result.state.finished).toBe(true)
    expect(result.state.draw).toBe(true)
  })

  it('合法摆盘不被误伤：对局正常结束', () => {
    const result = runBattle(optionsOf(boardOf('a'), boardOf('b')))
    expect(result.state.finished).toBe(true)
    expect(result.state.draw).toBe(true)
  })
})
