'use strict'

const path = require('node:path')

const APP_ENTRY_URL = 'app://openbaz/index.html'

function parseUrl(value) {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/** 开发地址必须显式指定端口。URL 解析会省略默认端口 80，因此先检查原始地址。 */
function normalizeDevUrl(value) {
  if (typeof value !== 'string') return null
  const input = value.trim()
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+(?:[/?#]|$)/iu.test(input)) return null
  return parseUrl(input)?.href ?? null
}

function isRendererUrl(url) {
  return url?.protocol === 'app:' && url.host.toLowerCase() === 'openbaz' &&
    url.username === '' && url.password === ''
}

/** 将应用来源的资源路径限制在桌面构建产物目录内。 */
function rendererFileOf(value, rendererRoot) {
  const url = parseUrl(value)
  if (!isRendererUrl(url)) return null

  let requestPath
  try {
    requestPath = decodeURIComponent(url.pathname).replace(/^\/+/u, '')
  } catch {
    return null
  }
  if (requestPath.includes('\\') || requestPath.includes(':') || requestPath.includes('\0')) return null
  // Windows 文件系统可能省略路径段末尾的点或空格，必须在比较路径之前拒绝。
  if (requestPath.split('/').some((segment) => /[. ]$/u.test(segment))) return null

  const file = path.resolve(rendererRoot, requestPath || 'index.html')
  const relative = path.relative(rendererRoot, file)
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null
  return file
}

/** 为主窗口注册导航与新窗口限制。devUrl 由 normalizeDevUrl 生成。 */
function installNavigationGuards(webContents, devUrl) {
  const devOrigin = devUrl === null ? null : new URL(devUrl).origin
  const guard = (details) => {
    const url = parseUrl(details.url)
    if (isRendererUrl(url)) return
    if (url !== null && devOrigin !== null && url.origin === devOrigin &&
      url.protocol === 'http:' && url.username === '' && url.password === '') return
    details.preventDefault()
  }

  webContents.on('will-navigate', guard)
  webContents.on('will-redirect', (details) => {
    if (details.isMainFrame) guard(details)
  })
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

module.exports = { APP_ENTRY_URL, installNavigationGuards, normalizeDevUrl, rendererFileOf }
