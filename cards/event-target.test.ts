// `from: event_target` 与 `trigger.target` 的 YAML 校验测试（《审阅.md》§AQ.1 / §AQ.2）
//
// 只测校验层：结构（`cardDtoSchema`）→ 语义（`validateCard`）。
// AQ.1：事件参数里没有 `card` 时写 `from: event_target` 必须报错（否则运行期静默空集）。
// AQ.2：`trigger.target` 的随机缩写（等价于对象写法的 `random: true`）必须拦截。

import { describe, expect, it } from 'vitest'
import { cardDtoSchema, parseYamlDocument, validateCard } from './schema.ts'
import type { CardDto, ValidationContext } from './schema.ts'
import type { ValidationError } from './types.ts'

function contextOf(text: string): ValidationContext {
  const doc = parseYamlDocument(text, 'event-target.yml')
  return { file: 'event-target.yml', positions: doc.positions }
}

function parseCard(text: string): { readonly dto: CardDto; readonly ctx: ValidationContext } {
  const ctx = contextOf(text)
  const parsed = cardDtoSchema.safeParse(parseYamlDocument(text, 'event-target.yml').value)
  expect(parsed.success).toBe(true)
  if (!parsed.success) throw new Error('测试夹具结构不合法')
  return { dto: parsed.data, ctx }
}

function errorsOf(text: string): readonly ValidationError[] {
  const { dto, ctx } = parseCard(text)
  return validateCard(dto, ctx, { fileName: 'event_target_card' }).filter(
    (issue) => (issue.severity ?? 'error') === 'error',
  )
}

function codesOf(text: string): string[] {
  return errorsOf(text).map((issue) => issue.code)
}

/**
 * 最小夹具：被动触发一个事件，动作 `charge` 打 `target`（卡牌目标）。
 * 被动触发的事件由 `trigger` 替换，动作目标由 `actionTarget` 替换。
 */
function cardYaml(trigger: string, actionTarget: string): string {
  return `id: event_target_card
name: 事件目标测试卡
version: 1
size: small
cooldown: 1.00
rarity: bronze
stats:
  atk: 1
abilities:
  - id: 1
    kind: passive
    trigger: ${trigger}
    actions:
      - do: charge
        target: ${actionTarget}
        seconds: 0.10
`
}

describe('from: event_target（AQ.1）', () => {
  it('事件带 card 参数（解冻）⇒ 合法', () => {
    const codes = codesOf(cardYaml('{ event: on_card_thawed }', '{ from: event_target }'))
    expect(codes).not.toContain('card.selector.event_target_unavailable')
  })

  it('事件没有 card 参数（玩家受伤）⇒ 拦下', () => {
    const codes = codesOf(cardYaml('{ event: on_player_damaged }', '{ from: event_target }'))
    expect(codes).toContain('card.selector.event_target_unavailable')
  })

  it('主动行动的 action 没有事件上下文 ⇒ 拦下', () => {
    const yaml = `id: event_target_card
name: 事件目标测试卡
version: 1
size: small
cooldown: 1.00
rarity: bronze
stats:
  atk: 1
abilities:
  - id: 1
    kind: active
    actions:
      - do: charge
        target: { from: event_target }
        seconds: 0.10
`
    expect(codesOf(yaml)).toContain('card.selector.event_target_unavailable')
  })
})

describe('trigger.target 的随机缩写（AQ.2）', () => {
  it('random_own_card ⇒ 拦下（确定性）', () => {
    const codes = codesOf(cardYaml('{ event: on_card_thawed, target: random_own_card }', 'self'))
    expect(codes).toContain('card.ability.trigger_target_not_deterministic')
  })

  it('random_enemy_card ⇒ 拦下', () => {
    const codes = codesOf(cardYaml('{ event: on_card_thawed, target: random_enemy_card }', 'self'))
    expect(codes).toContain('card.ability.trigger_target_not_deterministic')
  })

  it('确定性缩写相邻 ⇒ 合法', () => {
    const codes = codesOf(cardYaml('{ event: on_card_thawed, target: adjacent_to_self }', 'self'))
    expect(codes).not.toContain('card.ability.trigger_target_not_deterministic')
  })
})
