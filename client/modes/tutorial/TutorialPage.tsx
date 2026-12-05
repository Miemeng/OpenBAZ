// 教程页（第 110 组 §AL.5 = C）：把 `tutorial/` 的基础篇渲染成客户端内的 HTML 页面。
//
// 纪律：
//   · 内容来自仓库的 `tutorial/*.md`（构建时以 raw 文本内联，桌面版离线可读）；
//   · 不在客户端写文件、不访问网络；「进阶」仍维持文件分发现状，不在本页出现；
//   · 页面内的 `.md` 链接变成站内跳转（切到对应篇目），其余链接保持原样。
import { useMemo, useRef, useState, type MouseEvent } from 'react'
import { t } from '../../i18n/index.ts'
import { renderMarkdown } from './markdown.ts'

/** 构建时内联的教程原文（键是相对本文件的路径） */
const RAW = import.meta.glob('../../../tutorial/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Readonly<Record<string, string>>

/** 只在客户端内提供的「基础篇」；`advanced.md` 与 `templates/` 不进客户端 */
const BASE_DOCS = ['README.md', 'packs.md', 'cards.md', 'troubleshooting.md'] as const

const TITLES: Readonly<Record<string, string>> = {
  'README.md': '新手入门',
  'packs.md': '做内容包',
  'cards.md': '做一张卡',
  'troubleshooting.md': '排错',
}

/** 文件名 → 原文（路径前缀随构建方式变化，统一取 basename） */
const DOCS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(RAW).map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1), text]),
)

interface TutorialPageProps {
  readonly onClose: () => void
}

/** 全屏教程页（首页右下角的小按钮打开） */
export function TutorialPage({ onClose }: TutorialPageProps) {
  const [doc, setDoc] = useState<string>(BASE_DOCS[0])
  const bodyRef = useRef<HTMLDivElement>(null)

  const html = useMemo(() => renderMarkdown(DOCS[doc] ?? ''), [doc])

  /** 站内 `.md` 链接 → 切篇目；其余链接不动 */
  function handleClick(event: MouseEvent<HTMLDivElement>): void {
    const target = event.target as HTMLElement
    const anchor = target.closest('a')
    if (anchor === null) return
    const href = anchor.getAttribute('href') ?? ''
    if (!href.endsWith('.md')) return
    const name = href.slice(href.lastIndexOf('/') + 1)
    if (DOCS[name] === undefined) return
    event.preventDefault()
    setDoc(name)
    if (bodyRef.current !== null) bodyRef.current.scrollTop = 0
  }

  return (
    <div className="tutorial-overlay" role="dialog" aria-modal="true" aria-label={t('tutorial.title')}>
      <div className="tutorial">
        <header className="tutorial-head">
          <h2>{t('tutorial.title')}</h2>
          <button type="button" className="home-btn" onClick={onClose}>
            {t('tutorial.close')}
          </button>
        </header>

        <div className="tutorial-main">
          <nav className="tutorial-nav" aria-label={t('tutorial.title')}>
            {BASE_DOCS.map((name) => (
              <button
                key={name}
                type="button"
                className={name === doc ? 'tutorial-nav-btn tutorial-nav-btn-on' : 'tutorial-nav-btn'}
                onClick={() => {
                  setDoc(name)
                  if (bodyRef.current !== null) bodyRef.current.scrollTop = 0
                }}
              >
                {TITLES[name] ?? name}
              </button>
            ))}
          </nav>

          <div className="tutorial-body" ref={bodyRef}>
            <div
              className="tutorial-doc"
              onClick={handleClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
