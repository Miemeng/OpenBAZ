// 客户端外壳 —— 取数 / 注册 / 制表在这里；**宿主取数只在这里**（`runBattle` 在模拟模式的事件处理里）。
//
// 三条纪律：
//   ① **只有这里调用宿主取数 + 注册表**（`packSource.load()` 与 `registry.replaceAll()`）；
//      组件树其余部分只消费结果 —— 将来换宿主只改 `client/data/` 这一层；
//   ② 取数放 `useEffect` 是对的（它是"与外部世界同步"）；而 **`runBattle` 这类引擎调用只允许出现在
//      事件处理里** —— 两者别混为一谈；
//   ③ 校验诊断进状态栏清单。只有本次没有 error 才提交新快照（`replaceAll`），否则保留上一次提交的注册表。
//
// 第 106 组（106a）：启动即见**模式选择**（`home`）；选「自由对战」进主体（顶栏 + 摆盘 / 卡牌库）。
// 编辑态草稿放在**本组件**（不在 `SimulateBoard` 里）：切 tab / 回首页都不该丢摆盘（草稿只活在内存里）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CardRegistry } from '../cards/registry.ts'
import type { LoadedPack, LoadResult, ValidationError } from '../cards/types.ts'
import { ENGINE_VERSION } from '../engine/version.ts'
import { isDesktopHost, packSource } from './data/packSource.ts'
import { t } from './i18n/index.ts'
import { ModeSelect } from './modes/home/ModeSelect.tsx'
import { CardLibrary } from './modes/simulate/CardLibrary.tsx'
import { SimulateMode } from './modes/simulate/SimulateMode.tsx'
import { buildRows } from './state/cardLibrary.ts'
import { EMPTY_DRAFT, type SimulateDraft } from './state/simulateDraft.ts'

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly result: LoadResult }
  | { readonly status: 'failed'; readonly message: string }

type Tab = 'library' | 'board'

/** 顶层视图：首页（模式选择）/ 主体（顶栏 + 摆盘或卡牌库） */
type Screen = 'home' | 'main'

/** 内容包启停的本地存储键（§AL.4 = A：客户端清单，选择持久化） */
const ENABLED_PACKS_KEY = 'openbaz.enabledPacks'

/** 读本地选择：`null` = 从没设置过 = 全部启用 */
function readEnabledPacks(): readonly string[] | null {
  try {
    const raw = window.localStorage.getItem(ENABLED_PACKS_KEY)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    return parsed.filter((id): id is string => typeof id === 'string')
  } catch {
    // 隐私模式 / 存储被禁用：当作没设置过，全部启用
    return null
  }
}

/** 写本地选择（写失败只影响持久化，不影响本次会话） */
function writeEnabledPacks(ids: readonly string[]): void {
  try {
    window.localStorage.setItem(ENABLED_PACKS_KEY, JSON.stringify(ids))
  } catch {
    // 存储不可写时保持内存态，不打断界面
  }
}

/** 一条校验问题的单行文本（与 CLI 的 `formatIssue` 同口径：级别 / 码 / 文件:行 / 文案） */
function issueText(issue: ValidationError): string {
  const where =
    issue.file === undefined ? '' : `${issue.file}${issue.line === undefined ? '' : `:${String(issue.line)}`}`
  const severity = issue.severity ?? 'error'
  return `[${severity}] ${issue.code}${where === '' ? '' : `  ${where}`}  ${issue.message}`
}

export function App() {
  const registry = useMemo(() => new CardRegistry(), [])
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [issues, setIssues] = useState<readonly ValidationError[]>([])
  const [screen, setScreen] = useState<Screen>('home')
  const [tab, setTab] = useState<Tab>('board')
  const [draft, setDraft] = useState<SimulateDraft>(EMPTY_DRAFT)
  /** 加载提示默认收起，玩家按需展开诊断清单 */
  const [issuesOpen, setIssuesOpen] = useState(false)
  /** 全部内容包（清单用；停用的包也要列出来） */
  const [allPacks, setAllPacks] = useState<readonly LoadedPack[]>([])
  /** 当前勾选启用内容包；`null` = 从没设置过 = 全部启用 */
  const [enabledPacks, setEnabledPacks] = useState<readonly string[] | null>(readEnabledPacks)
  // 取数发生在 `useEffect` 里，不能依赖 `enabledPacks`（否则勾选就会立刻重载）；
  // 「勾选 → 点重载才生效」需要读最新值，走 ref。
  const enabledPacksRef = useRef(enabledPacks)

  // "模组 → 重载"按钮的落点：`loadPacks` 无内部状态、可重复调用（本轮不接 fs.watch）
  const load = useCallback(async (): Promise<void> => {
    setState({ status: 'loading' })
    try {
      const result = await packSource.load()
      setIssues(result.errors)
      setIssuesOpen(false)
      setAllPacks(result.packs)
      const fatal = result.errors.some((issue) => (issue.severity ?? 'error') === 'error')
      if (!fatal) {
        // §AL.4 = A：按本地勾选过滤后再提交；未勾选的包不加载（引用它的阵容会导入失败）
        const enabled = enabledPacksRef.current
        const active =
          enabled === null ? result.packs : result.packs.filter((pack) => enabled.includes(pack.packId))
        registry.replaceAll(active)
        setState({ status: 'ready', result: { ...result, packs: active } })
      } else {
        // 有 error 时保留已有注册表；没有 ready 的界面状态时显示空卡池和诊断。
        setState((previous) =>
          previous.status === 'ready' ? previous : { status: 'ready', result: { packs: [], errors: result.errors } },
        )
      }
    } catch (error) {
      setState({ status: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [registry])

  useEffect(() => {
    void load()
  }, [load])

  /** 勾选 / 取消一个内容包：立即持久化，点「重载卡牌」才真正生效（§AL.4 = A） */
  const togglePack = useCallback(
    (id: string): void => {
      const current = enabledPacksRef.current ?? allPacks.map((pack) => pack.packId)
      const next = current.includes(id) ? current.filter((packId) => packId !== id) : [...current, id]
      enabledPacksRef.current = next
      setEnabledPacks(next)
      writeEnabledPacks(next)
    },
    [allPacks],
  )

  const rows = useMemo(() => (state.status === 'ready' ? buildRows(state.result.packs) : []), [state])
  const errors = issues
  const packs = state.status === 'ready' ? state.result.packs : []
  const loading = state.status === 'loading'

  /** 进入自由对战：主体 + 摆盘 */
  const enterFreeBattle = useCallback((): void => {
    setScreen('main')
    setTab('board')
  }, [])

  /** 卡牌库（主体内的库页；106d 会换成右侧抽屉） */
  const openLibrary = useCallback((): void => {
    setScreen('main')
    setTab('library')
  }, [])

  /** 加载提示节点：每次加载先展开一次，关掉后收成一颗小按钮 */
  const errorsNode =
    errors.length === 0 ? null : issuesOpen ? (
      <section className="issues-panel">
        <div className="issues-head">
          <span>{t('app.issuesTitle', { count: errors.length })}</span>
          <button
            type="button"
            className="issues-close"
            onClick={() => {
              setIssuesOpen(false)
            }}
          >
            {t('app.issuesDismiss')}
          </button>
        </div>
        <ul className="issues">
          {errors.map((issue, index) => (
            <li key={`${issue.code}-${String(index)}`}>{issueText(issue)}</li>
          ))}
        </ul>
      </section>
    ) : (
      <button
        type="button"
        className="issues-toggle"
        onClick={() => {
          setIssuesOpen(true)
        }}
      >
        {t('app.issuesShow', { count: errors.length })}
      </button>
    )

  if (screen === 'home') {
    return (
      <div className="app app-home">
        <ModeSelect
          packs={packs}
          allPacks={allPacks}
          enabledPacks={enabledPacks ?? allPacks.map((pack) => pack.packId)}
          cards={rows.length}
          issues={errors.length}
          loading={loading}
          onTogglePack={togglePack}
          onFreeBattle={enterFreeBattle}
          onLibrary={openLibrary}
          onReload={() => {
            void load()
          }}
          onShowIssues={() => {
            setIssuesOpen(true)
          }}
        />

        {state.status === 'failed' && <p className="failure">{t('app.loadError', { detail: state.message })}</p>}

        {issuesOpen && errorsNode}

        {/* 桌面版首次启动只有 `packs/base`（它没有卡）⇒ 空列表时明确告诉玩家把包放哪儿 */}
        {state.status === 'ready' && isDesktopHost && rows.length === 0 && (
          <p className="hint no-cards">{t('app.noCards', { path: '%APPDATA%\\OpenBaz\\packs' })}</p>
        )}
      </div>
    )
  }

  return (
    <div className={tab === 'board' ? 'app app-board' : 'app'}>
      <header className="topbar">
        <button type="button" className="brand brand-btn" onClick={() => { setScreen('home') }} title={t('app.backHome')}>
          <div>
            <h1 className="brand-wordmark" aria-label={t('app.title')}>
              <img className="brand-mark" src="./logo-mark.png" alt="" width={26} height={26} />
              <span>{t('app.title').slice(1)}</span>
            </h1>
            <p className="subtitle">{t('app.subtitle', { version: ENGINE_VERSION })}</p>
          </div>
        </button>
        <div className="topbar-actions">
          <nav className="tabs">
            <button
              type="button"
              className="tab"
              onClick={() => { setScreen('home') }}
            >
              {t('app.navHome')}
            </button>
            <button
              type="button"
              className={tab === 'library' ? 'tab tab-on' : 'tab'}
              onClick={() => {
                setTab('library')
              }}
            >
              {t('app.navLibrary')}
            </button>
            <button
              type="button"
              className={tab === 'board' ? 'tab tab-on' : 'tab'}
              onClick={() => {
                setTab('board')
              }}
            >
              {t('app.navBoard')}
            </button>
          </nav>
          <button
            type="button"
            className="reload"
            onClick={() => {
              void load()
            }}
            disabled={loading}
          >
            {loading ? t('app.reloading') : t('app.reload')}
          </button>
        </div>
      </header>

      {state.status === 'ready' && tab === 'library' && (
        <p className="summary">
          {t('app.summary', {
            packs: state.result.packs.length,
            cards: rows.length,
            skills: state.result.packs.reduce((sum, pack) => sum + pack.skills.length, 0),
            issues: errors.length,
          })}
        </p>
      )}

      {errorsNode}

      {state.status === 'loading' && <p className="hint">{t('app.loadingHint')}</p>}
      {state.status === 'failed' && (
        <p className="failure">{t('app.loadError', { detail: state.message })}</p>
      )}

      {state.status === 'ready' && tab === 'library' && (
        <CardLibrary registry={registry} rows={rows} packs={state.result.packs} />
      )}
      {state.status === 'ready' && tab === 'board' && (
        <SimulateMode draft={draft} onChange={setDraft} packs={state.result.packs} registry={registry} />
      )}

      {tab === 'library' && (
      <footer className="footer">
        当前可用：卡牌库取数 · 摆盘（选卡 → 点格子）· <code>runBattle()</code> 同步结算 ·
        逐帧回放（播放 / 步进 / 跳转 / 倍速 + 血量 / 护盾 / 持续效果 / 行动条 / 飘字 / 触发高亮）。
        种子留空则用 <code>crypto.getRandomValues</code> 生成一次并回显。
      </footer>
      )}
    </div>
  )
}
