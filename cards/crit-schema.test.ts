// 暴击数值与 `on_critical` 时机词的 YAML 校验测试（《审阅.md》§AM.3 / §AM.7）
//
// 只测校验层：结构（`cardDtoSchema`）→ 语义（`validateCard`）。
// 合法数据通过、非法数据按各自错误码拦下，未知时机词仍按既有口径只 warn。

import { describe, expect, it } from 'vitest'
import { cardDtoSchema, parseYamlDocument, validateCard } from './schema.ts'
import type { CardDto, ValidationContext } from './schema.ts'
import type { ValidationError } from './types.ts'

function contextOf(text: string): ValidationContext {
  const doc = parseYamlDocument(text, 'crit.yml')
  return { file: 'crit.yml', positions: doc.positions }
}

function parseCard(text: string): { readonly dto: CardDto; readonly ctx: ValidationContext } {
  const ctx = contextOf(text)
  const parsed = cardDtoSchema.safeParse(parseYamlDocument(text, 'crit.yml').value)
  expect(parsed.success).toBe(true)
  if (!parsed.success) throw new Error('测试夹具结构不合法')
  return { dto: parsed.data, ctx }
}

function errorsOf(text: string): readonly ValidationError[] {
  const { dto, ctx } = parseCard(text)
  return validateCard(dto, ctx, { fileName: 'crit_card' }).filter((issue) => (issue.severity ?? 'error') === 'error')
}

/** 一张带暴击数值的最小卡；`stats` 由用例替换。 */
function cardYaml(stats: string, extraAbility = ''): string {
  return `id: crit_card
name: 暴击测试卡
version: 1
size: small
cooldown: 1.50
rarity: bronze
stats:
${stats}
abilities:
  - id: 1
    kind: active
    actions:
      - do: deal_damage
        target: enemy_player
        amount: { ref: self.atk }
${extraAbility}`
}

describe('stats.critChance / stats.critMultiplier（AM.2 / AM.3）', () => {
  it('合法的 50% / 2 倍通过', () => {
    expect(errorsOf(cardYaml('  atk: 10\n  critChance: 50\n  critMultiplier: 2'))).toEqual([])
  })

  it('暴击倍率是额外乘区，0.5 合法（暴击 = 1.5 倍）', () => {
    expect(errorsOf(cardYaml('  atk: 10\n  critChance: 50\n  critMultiplier: 0.5'))).toEqual([])
  })

  it('缺省时完全合法（旧卡永不暴击）', () => {
    expect(errorsOf(cardYaml('  atk: 10'))).toEqual([])
  })

  it('暴击率允许突破 100（恒暴击）', () => {
    expect(errorsOf(cardYaml('  atk: 10\n  critChance: 250\n  critMultiplier: 2'))).toEqual([])
  })

  it('暴击率为负 → 拦下', () => {
    const codes = errorsOf(cardYaml('  atk: 10\n  critChance: -5')).map((issue) => issue.code)
    expect(codes).toContain('card.stats.crit_chance_negative')
  })

  it('暴击倍率为负 → 拦下', () => {
    const codes = errorsOf(cardYaml('  atk: 10\n  critMultiplier: -0.5')).map((issue) => issue.code)
    expect(codes).toContain('card.stats.crit_multiplier_negative')
  })
})

describe('on_critical 时机词（AM.7 = B）', () => {
  it('被动可以声明 on_critical，只带目标参数（不带数值）', () => {
    const extra = `  - id: 2
    kind: passive
    trigger: { event: on_critical }
    actions:
      - do: heal_player
        target: own_player
        amount: 1
`
    expect(errorsOf(cardYaml('  atk: 10\n  critChance: 50\n  critMultiplier: 2', extra))).toEqual([])
  })

  it('on_player_damaged 现在可以读 critical / declared_amount', () => {
    const extra = `  - id: 2
    kind: passive
    trigger: { event: on_player_damaged }
    condition: { cmp: gt, left: { var: critical }, right: 0 }
    actions:
      - do: heal_player
        target: own_player
        amount: 1
`
    expect(errorsOf(cardYaml('  atk: 10', extra))).toEqual([])
  })

  it('未广播的时机词仍然只 warn（不影响通过）', () => {
    const extra = `  - id: 2
    kind: passive
    trigger: { event: on_battle_something }
    actions:
      - do: heal_player
        target: own_player
        amount: 1
`
    expect(errorsOf(cardYaml('  atk: 10', extra))).toEqual([])
  })
})
