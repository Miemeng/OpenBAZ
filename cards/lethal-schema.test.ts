// 濒死窗口（第 102 组 / AP.5–6）的 YAML 校验测试：
// `on_player_lethal` + `immediate` 的组合规则、只放行治疗、目标固定为事件玩家。

import { describe, expect, it } from 'vitest'
import { cardDtoSchema, parseYamlDocument, validateCard } from './schema.ts'
import type { CardDto, ValidationContext } from './schema.ts'
import type { ValidationError } from './types.ts'

function contextOf(text: string): ValidationContext {
  const doc = parseYamlDocument(text, 'lethal.yml')
  return { file: 'lethal.yml', positions: doc.positions }
}

function cardYaml(trigger: string, actions: string): string {
  return `id: lethal_card
name: 濒死测试卡
version: 1
size: small
cooldown: -1
rarity: bronze
stats:
  atk: 1
  value: 1
abilities:
  - id: 1
    kind: passive
${trigger}
    actions:
${actions}`
}

function issuesOf(text: string): readonly ValidationError[] {
  const ctx = contextOf(text)
  const parsed = cardDtoSchema.safeParse(parseYamlDocument(text, 'lethal.yml').value)
  expect(parsed.success).toBe(true)
  if (!parsed.success) throw new Error('测试夹具结构不合法')
  const dto = parsed.data as CardDto
  return validateCard(dto, ctx, { fileName: 'lethal_card' })
}

function codesOf(text: string): readonly string[] {
  return issuesOf(text).map((issue) => issue.code)
}

const LETHAL = `    trigger:
      event: on_player_lethal
      immediate: true`

describe('濒死窗口校验（AP.5）', () => {
  it('合法：on_player_lethal + immediate + heal_player（不写 target）', () => {
    const issues = issuesOf(cardYaml(LETHAL, '      - do: heal_player\n        amount: 10'))
    expect(issues.filter((issue) => (issue.severity ?? 'error') === 'error')).toEqual([])
  })

  it('on_player_lethal 没写 immediate ⇒ 警告永不触发', () => {
    const text = cardYaml('    trigger:\n      event: on_player_lethal', '      - do: heal_player\n        amount: 10')
    expect(codesOf(text)).toContain('card.ability.immediate_required')
  })

  it('immediate 写在别的时机 ⇒ 只报 NOTE（运行时仍按普通触发排队）', () => {
    const text = cardYaml('    trigger:\n      event: battle_start\n      immediate: true', '      - do: heal_player\n        amount: 10')
    const note = issuesOf(text).find((issue) => issue.code === 'card.ability.immediate_unsupported')
    expect(note?.severity).toBe('note')
  })

  it('濒死窗口只放行治疗：deal_damage ⇒ error', () => {
    const text = cardYaml(LETHAL, '      - do: deal_damage\n        target: enemy_player\n        amount: 1')
    expect(codesOf(text)).toContain('card.ability.lethal_action_invalid')
  })

  it('濒死窗口里写非本方目标 ⇒ 忽略并警告', () => {
    const text = cardYaml(LETHAL, '      - do: heal_player\n        target: enemy_player\n        amount: 10')
    const issue = issuesOf(text).find((entry) => entry.code === 'card.ability.lethal_heal_target_ignored')
    expect(issue?.severity).toBe('warn')
  })
})
