import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

type NavigationEventName = 'will-navigate' | 'will-redirect'

interface NavigationDetails {
  readonly url: string
  readonly isMainFrame: boolean
  readonly preventDefault: () => void
}

type NavigationListener = (details: NavigationDetails) => void
type WindowOpenHandler = (details: { readonly url: string }) => { readonly action: 'deny' | 'allow' }

interface NavigationContents {
  on(name: NavigationEventName, listener: NavigationListener): void
  setWindowOpenHandler(handler: WindowOpenHandler): void
}

const loadCjs = createRequire(import.meta.url)
const { APP_ENTRY_URL, normalizeDevUrl, installNavigationGuards, rendererFileOf } = loadCjs('./navigation.cjs') as {
  readonly APP_ENTRY_URL: string
  normalizeDevUrl(value: string | undefined): string | null
  installNavigationGuards(contents: NavigationContents, devUrl: string | null): void
  rendererFileOf(value: string, rendererRoot: string): string | null
}

function guardedContents(devUrl: string | null) {
  const listeners = new Map<NavigationEventName, NavigationListener>()
  let windowOpenHandler: WindowOpenHandler | undefined
  installNavigationGuards({
    on(name, listener) {
      listeners.set(name, listener)
    },
    setWindowOpenHandler(handler) {
      windowOpenHandler = handler
    },
  }, devUrl)

  return {
    isBlocked(name: NavigationEventName, url: string, isMainFrame = true): boolean {
      const listener = listeners.get(name)
      if (listener === undefined) throw new Error(`缺少 ${name} 处理器`)
      let blocked = false
      listener({ url, isMainFrame, preventDefault: () => { blocked = true } })
      return blocked
    },
    open(url: string) {
      if (windowOpenHandler === undefined) throw new Error('缺少新窗口处理器')
      return windowOpenHandler({ url })
    },
  }
}

describe('normalizeDevUrl', () => {
  it.each([
    ['http://127.0.0.1:5173', 'http://127.0.0.1:5173/'],
    ['http://LOCALHOST:80/replay?seed=42', 'http://localhost/replay?seed=42'],
    ['http://localhost:5173/replay?seed=42', 'http://localhost:5173/replay?seed=42'],
  ])('规范化本机开发地址 %s', (value, expected) => {
    expect(normalizeDevUrl(value)).toBe(expected)
  })

  it.each([
    undefined,
    'invalid',
    'http://localhost/replay',
    'http://localhost:65536/',
    'https://localhost:5173/',
    'http://example.test:5173/',
    'http://localhost.example.test:5173/',
    'http://localhost:5173@example.test/',
    'http://user:secret@localhost:5173/',
    'http://127.1:5173/',
    'file:///C:/OpenBaz/index.html',
    'app://openbaz/index.html',
  ])('拒绝不在开发白名单内的地址 %s', (value) => {
    expect(normalizeDevUrl(value)).toBeNull()
  })
})

describe('installNavigationGuards', () => {
  it('主窗口放行打包来源和配置的开发来源', () => {
    const contents = guardedContents(normalizeDevUrl('http://localhost:5173/editor'))

    expect(contents.isBlocked('will-navigate', APP_ENTRY_URL)).toBe(false)
    expect(contents.isBlocked('will-navigate', 'app://openbaz/other.html#replay')).toBe(false)
    expect(contents.isBlocked('will-navigate', 'http://localhost:5173/replay?seed=42')).toBe(false)
  })

  it.each([
    'https://example.test/',
    'http://localhost:5174/',
    'http://127.0.0.1:5173/',
    'app://packs/base/images/card.png',
    'app://openbaz.example.test/index.html',
    'file:///C:/OpenBaz/index.html',
  ])('主窗口阻止跳转到其他来源 %s', (url) => {
    const contents = guardedContents(normalizeDevUrl('http://localhost:5173/'))
    expect(contents.isBlocked('will-navigate', url)).toBe(true)
  })

  it('没有开发地址时只放行打包来源', () => {
    const contents = guardedContents(null)

    expect(contents.isBlocked('will-navigate', APP_ENTRY_URL)).toBe(false)
    expect(contents.isBlocked('will-navigate', 'http://localhost:5173/')).toBe(true)
  })

  it('主框架重定向遵循相同的来源限制', () => {
    const contents = guardedContents(normalizeDevUrl('http://127.0.0.1:5173/'))

    expect(contents.isBlocked('will-redirect', 'http://127.0.0.1:5173/replay')).toBe(false)
    expect(contents.isBlocked('will-redirect', 'https://example.test/')).toBe(true)
  })

  it('拒绝所有新窗口，包括同源地址', () => {
    const contents = guardedContents(normalizeDevUrl('http://localhost:5173/'))

    expect(contents.open(APP_ENTRY_URL)).toEqual({ action: 'deny' })
    expect(contents.open('http://localhost:5173/')).toEqual({ action: 'deny' })
    expect(contents.open('https://example.test/')).toEqual({ action: 'deny' })
  })
})

describe('rendererFileOf', () => {
  const rendererRoot = resolve('dist')

  it('解析首页和构建后的静态资源路径', () => {
    expect(APP_ENTRY_URL).toBe('app://openbaz/index.html')
    expect(rendererFileOf(APP_ENTRY_URL, rendererRoot)).toBe(resolve(rendererRoot, 'index.html'))
    expect(rendererFileOf('app://openbaz/', rendererRoot)).toBe(resolve(rendererRoot, 'index.html'))
    expect(rendererFileOf('app://openbaz/assets/index.js?v=1', rendererRoot)).toBe(resolve(rendererRoot, 'assets', 'index.js'))
  })

  it.each([
    'app://packs/base/images/card.png',
    'app://openbaz.example.test/index.html',
    'app://openbaz/%2e%2e%2fpackage.json',
    'app://openbaz/..%20/package.json',
    'app://openbaz/assets%5c..%5c..%5cpackage.json',
    'app://openbaz/C%3a/Windows/win.ini',
    'app://openbaz/assets/%ZZ.js',
  ])('拒绝无效或不在渲染资源根下的地址 %s', (url) => {
    expect(rendererFileOf(url, rendererRoot)).toBeNull()
  })
})
