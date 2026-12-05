// 确定性摘要：把一局的**结构化产物**投影成固定字段后序列化为规范文本，
// 供 `tools/regression-check.mjs` 求 sha256 作为回归判据。
//
// 判据只覆盖**判定相关**的内容：
//   · 终局结果（胜利方式 / 胜者 / 平局 / 时钟与触发帧）
//   · 双方终局血量 / 上限 / 护盾
//   · 完整结构化动作日志 `ActionLog[]` 的固定字段投影
//   · **不包含**分级消息 `messages`、渲染文本、玩家名、语言表或任何活对象
//
// 规范序列化约定：**显式字段列表**、对象键**排序**、`undefined` 键跳过、
// 数字按 JS 十进制字符串 —— 不依赖 `JSON.stringify` 的键序，也不含任何时间戳 / 路径。

import type { ActionEffect, ActionLog, BoardCard } from '../engine/types.ts'
import type { BattleResult } from '../engine/tick.ts'

/** 一个值是不是普通对象（排除 null / 数组）。 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 规范 JSON：对象键排序、跳过 `undefined`、数组保序。
 *
 * @param value 任意可序列化值
 * @returns 稳定的文本（同一结构必然得到同一字符串）
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  if (isPlainObject(value)) {
    const pairs: string[] = []
    for (const key of Object.keys(value).sort()) {
      const item = value[key]
      if (item === undefined) continue
      pairs.push(`${JSON.stringify(key)}:${canonicalJson(item)}`)
    }
    return `{${pairs.join(',')}}`
  }
  return 'null'
}

/**
 * 卡牌目标的稳定投影：只保留定位标识，不序列化 `BoardCard` / `Card` 活对象。
 *
 * @param card 日志里记录的卡牌引用
 */
function digestCard(card: BoardCard): Record<string, unknown> {
  return {
    cardId: card.card.id,
    instanceId: card.instanceId,
    owner: card.owner,
    slot: card.slot,
  }
}

/**
 * 一条效果记录的显式投影。
 *
 * 数值都是结算当时写入的固定字段；卡牌目标走 `digestCard`，
 * 因此后续状态变化不会回写摘要，新增 `BoardCard` 字段也不会隐式改变基准。
 *
 * @param effect 原语结算的观测结果
 */
function digestEffect(effect: ActionEffect): Record<string, unknown> {
  return {
    kind: effect.kind,
    targetSide: effect.targetSide,
    amount: effect.amount,
    hpAfter: effect.hpAfter,
    shieldAfter: effect.shieldAfter,
    absorbed: effect.absorbed,
    baseAmount: effect.baseAmount,
    declaredAmount: effect.declaredAmount,
    critical: effect.critical,
    critMultiplier: effect.critMultiplier,
    stat: effect.stat,
    status: effect.status,
    durationSeconds: effect.durationSeconds,
    enchantId: effect.enchantId,
    dots: effect.dots,
    burnStacks: effect.burnStacks,
    poisonStacks: effect.poisonStacks,
    regenStacks: effect.regenStacks,
    cleansedBurn: effect.cleansedBurn,
    cleansedPoison: effect.cleansedPoison,
    card: effect.card === undefined ? undefined : digestCard(effect.card),
  }
}

/**
 * 一条动作日志的显式投影。
 *
 * @param entry 结构化动作日志
 */
function digestLog(entry: ActionLog): Record<string, unknown> {
  return {
    cs: entry.cs,
    tick: entry.tick,
    actorSide: entry.actorSide,
    actor: entry.actor,
    sourceKind: entry.sourceKind,
    ordinal: entry.ordinal,
    effects: entry.effects.map(digestEffect),
  }
}

/**
 * 一局的结构化摘要（**与语言无关**：同样的这局，换 `locale` 得到的摘要逐字节相同）。
 *
 * @param result `runBattle` 的产物
 * @returns 规范 JSON 文本（由调用方决定要不要再求 hash）
 */
export function battleDigest(result: BattleResult): string {
  const { state } = result
  return canonicalJson({
    victory: result.victory,
    seed: state.seed,
    timeCs: state.timeCs,
    triggerFrame: state.triggerFrame,
    finished: state.finished,
    winner: state.winner,
    draw: state.draw,
    players: {
      1: { hp: state.players[1].hp, maxHp: state.players[1].maxHp, shield: state.players[1].shield },
      2: { hp: state.players[2].hp, maxHp: state.players[2].maxHp, shield: state.players[2].shield },
    },
    log: result.log.map(digestLog),
  })
}
