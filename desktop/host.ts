// 桌面宿主（Electron）的数据层：读包 / 读阵容 / 存阵容三件事的**纯函数**。
//
// 为什么单独一层：`cards/loader.ts` 是 TS（zod + js-yaml），而主进程按 AI.3 用**纯 JS** 写
// ⇒ 这一层由 Vite 打成 CJS（`npm run desktop:host` → `desktop/dist/host.cjs`），主进程 `require` 产物。
// 纪律：这里**不碰 Electron API**（只吃路径、吐数据），便于单测与将来换宿主。
import type { Dirent } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { loadPacks } from '../cards/loader.ts'
import type { LoadResult } from '../cards/types.ts'

/** 阵容文件的形状（与渲染层 `client/data/packSource.ts` 的 `DeckText` 同形） */
export interface DeckText {
  /** 固定写成 `decks/<相对路径>`（POSIX 分隔符）：渲染层按这个前缀剥掉后显示 */
  readonly path: string
  readonly text: string
}

/**
 * 读一个数据根下的全部内容包。
 *
 * @param root `userData/packs`（或 `OPENBAZ_DATA_DIR` 指定的目录）
 * @returns `LoadResult` —— 读取层**从不抛异常**，坏文件只进 `errors`
 */
export async function loadPacksAt(root: string): Promise<LoadResult> {
  return loadPacks(root)
}

interface DeckFile {
  readonly absolute: string
  readonly relative: string
}

/**
 * 递归收集目录下的阵容文件（`decks/` 允许二级及更深目录）。
 *
 * @param dir 当前目录
 * @param relDir 相对 `decks/` 的 POSIX 路径前缀（根目录为空串）
 * @returns 文件绝对路径 + 相对路径；目录不存在或不可读 ⇒ 空数组
 */
async function collectDeckFiles(dir: string, relDir = ''): Promise<readonly DeckFile[]> {
  let entries: Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files: DeckFile[] = []
  for (const entry of entries) {
    const relative = relDir === '' ? entry.name : `${relDir}/${entry.name}`
    const absolute = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectDeckFiles(absolute, relative)))
    } else if (entry.isFile() && /\.ya?ml$/iu.test(entry.name)) {
      files.push({ absolute, relative })
    }
  }
  return files
}

/**
 * 递归列出目录下的阵容文件（`.yml` / `.yaml`，按相对路径排序）。
 *
 * @param dir `userData/decks`
 * @returns 每个文件一条，`path` 为 `decks/<相对路径>` 的 POSIX 形式；目录不存在 ⇒ 空数组
 */
export async function listDecksAt(dir: string): Promise<readonly DeckText[]> {
  const files = [...(await collectDeckFiles(dir))]
  files.sort((left, right) => (left.relative < right.relative ? -1 : left.relative > right.relative ? 1 : 0))
  const out: DeckText[] = []
  for (const file of files) {
    out.push({ path: `decks/${file.relative}`, text: await readFile(file.absolute, 'utf8') })
  }
  return out
}

/**
 * 把一份阵容 YAML 写进目录（同名覆盖）。
 *
 * @param dir `userData/decks`
 * @param name 渲染层给的文件名（如 `A_01.yml`，也可带目录前缀）；**先取 basename 丢弃目录前缀**，再校验 basename 的字符与扩展名
 * @param text 完整 YAML 原文
 * @returns 写成功后的相对路径（`decks/<文件名>`）
 * @throws 文件名不合法时抛错（由主进程转成 IPC 拒绝）
 */
export async function saveDeckAt(dir: string, name: string, text: string): Promise<{ readonly path: string }> {
  const safe = basename(name)
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml$/u.test(safe)) {
    throw new Error(`非法的阵容文件名：${name}`)
  }
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, safe), text, 'utf8')
  return { path: `decks/${safe}` }
}
