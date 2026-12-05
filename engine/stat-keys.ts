/**
 * **`stats` / `stat` 字段封闭词表的唯一来源**（技术债第 5 条的收口，见下）。
 *
 * 为什么单独成文件、且放在 `engine/`：
 *  - `stats` 是**开放数值表**，但"哪些键是引擎认识的"必须有一份**权威清单** —— 校验层
 *    （`cards/schema.ts`）要用它报"未知属性键"，光环层（`engine/aura.ts`）要用它判"哪些 stat 禁止"，
 *    将来引擎新增属性 / DOT 数值位时也只应该改**这一处**；
 *  - 放在 `engine/` 而不是 `cards/`：词表描述的是**引擎怎么读属性**，属引擎契约；
 *    `cards/` 作为下游引用它（依赖方向仍是 `cards → engine`，不反向）。
 *
 * 技术债第 5 条的收口（ `` = A"词表改由引擎侧导出"）：
 * 原状是 `cards/schema.ts` 抄了一份、`engine/aura.ts` 又写了两个 `FORBIDDEN_*` 集合，
 * "引擎加了新属性、包侧却写不了"要同时改三处。现在**词表唯一来源 = 本文件**；
 * `FORBIDDEN_*`（政策：光环不许改哪些）仍留在 `engine/aura.ts`，不属本文件职责。
 */

/**
 * 卡牌 / 技能 `stats` 开放表的**已知键**。
 *
 * 命名：**全词优先**，只保留既有的几个缩写（`atk` / `hp` / `maxHp` / `cdp` —— `cdp` 是冷却百分比系数的既有约定）；
 * 缩写必须能**唯一还原**（`sol` 这类一律不准），且**同一概念全链路同名** —— 卡面 `stats`、玩家侧持续效果、
 * 日志、帧快照用同一个词，所以 `burn` / `poison` / `regen` **同时**是卡面键与玩家侧数值位。
 */
export const STAT_KEYS = [
  'atk',
  'speed',
  'shield',
  'heal',
  'burn',
  'poison',
  'regen',
  'haste',
  'slow',
  'freeze',
  'charge',
  'cdp',
  /**
   * **固定减冷却**（`cdFlat`，秒，可为负）——**冷却的加减全部集中在这里**（RW 2026-12-05 定稿：
   * `cooldown` 是卡面顶层的底数，**不属于 `stats`**）。
   *
   * 行动周期 = `max(1s, round((cooldown − cdFlat) × cdp ÷ 100 ÷ 速度倍率))`：先减固定秒，再乘
   * 百分比与速度；卡面 / 附魔 / `gain_stat` / 光环 `apply` 都能给 `cdFlat`。
   */
  'cdFlat',
  /**
   * **多重释放的轮数**（`multicast`，新）：一次行动里按顺序释放的轮数增量。
   * 有效轮数 = `max(1, 卡面顶层 multicast + 局内修正)`；修正来自卡面 / 附魔 / `gain_stat` / 光环 `apply`。
   */
  'multicast',
  /**
   * **弹药**（`ammo`）：卡牌实例的余量，开战按 `stats.ammo` 初始化，局内只由 `gain_stat` 增减。
   * 扣减在一次行动里只生效第一笔（`multicast` 各轮共享一发）；不能为负。
   */
  'ammo',
  /**
   * **计数**（`cnt`）：卡牌实例的整数计数，开战按 `stats.cnt` 初始化，局内只由 `gain_stat` 增减。
   * 无上限、可为负；不参与战斗数值修正链。
   */
  'cnt',
  /**
   * **暴击率**（`critChance`，百分数）：0 = 永不暴击；**可超过 100**（按数值参与判定，恒命中）。
   * 只作用于**卡牌主动行动**（被动 / 技能永不暴击）；持续效果的周期跳伤同样永不暴击，
   * 但`gain_stat` 施加毒火时是**层数**参与暴击。
   */
  'critChance',
  /**
   * **暴击倍率**（`critMultiplier`，额外乘区）：暴击后声明值 = 暴击前声明值 × (1 + 本值)，下限 0。
   * 缺省 1（暴击 = 两倍）；`engine/primitives.ts` 的 `DEFAULT_CRIT_MULTIPLIER`。
   */
  'critMultiplier',
  /**
   * **卡牌价值**（ 新增， ``）：该卡在商店 / 合成里的价值读数。
   * 缺省由**当前品阶**的 `value`（品阶表项）初始化，卡面写了则以卡面为准。
   * 取代此前的 `buyPrize` / `prize` 两个卡面字段。
   */
  'value',
] as const

/** 持续效果的三个数值位（已是 `STAT_KEYS` 的子集：卡面写层数、玩家侧写状态，同一个词）。 */
export const DOT_STAT_KEYS = ['burn', 'poison', 'regen'] as const

/** `stat` 字段的**完整封闭词表** = 属性表 + 三个持续效果数值位（去重后即属性表）。 */
export const ALL_STAT_KEYS: readonly string[] = [...new Set<string>([...STAT_KEYS, ...DOT_STAT_KEYS])]
