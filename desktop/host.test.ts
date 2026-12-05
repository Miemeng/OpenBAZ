// 桌面数据层的阵容清单：递归、POSIX 路径、稳定排序与目录缺失。
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { listDecksAt, saveDeckAt } from './host.ts'

const roots: string[] = []

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'openbaz-decks-'))
  roots.push(root)
  return root
}

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

describe('listDecksAt', () => {
  it('递归收集嵌套目录，返回 decks/<相对路径> 的 POSIX 路径', async () => {
    const root = await tempDir()
    await mkdir(join(root, 'nested', 'deep'), { recursive: true })
    await writeFile(join(root, 'z.yml'), 'z')
    await writeFile(join(root, 'nested', 'deep', 'b.yaml'), 'b')
    await writeFile(join(root, 'nested', 'c.yml'), 'c')

    const decks = await listDecksAt(root)
    expect(decks.map((deck) => deck.path)).toEqual([
      'decks/nested/c.yml',
      'decks/nested/deep/b.yaml',
      'decks/z.yml',
    ])
    expect(decks.map((deck) => deck.text)).toEqual(['c', 'b', 'z'])
    expect(decks.every((deck) => !deck.path.includes('\\'))).toBe(true)
  })

  it('排序与目录返回顺序无关（文件名升序、同目录稳定）', async () => {
    const root = await tempDir()
    await writeFile(join(root, 'b.yml'), 'b')
    await writeFile(join(root, 'a.yml'), 'a')
    await writeFile(join(root, 'a.yaml'), 'a-yaml')

    const paths = (await listDecksAt(root)).map((deck) => deck.path)
    expect(paths).toEqual(['decks/a.yaml', 'decks/a.yml', 'decks/b.yml'])
  })

  it('只收 .yml / .yaml，排除其它扩展名与目录', async () => {
    const root = await tempDir()
    await mkdir(join(root, 'folder.yml'), { recursive: true })
    await writeFile(join(root, 'ok.yml'), 'ok')
    await writeFile(join(root, 'ok.yaml'), 'ok')
    await writeFile(join(root, 'skip.txt'), 'skip')
    await writeFile(join(root, 'skip.yml.txt'), 'skip')
    await writeFile(join(root, 'README.md'), 'skip')

    const paths = (await listDecksAt(root)).map((deck) => deck.path)
    expect(paths).toEqual(['decks/ok.yaml', 'decks/ok.yml'])
  })

  it('目录不存在 ⇒ 空数组', async () => {
    const root = await tempDir()
    expect(await listDecksAt(join(root, 'missing'))).toEqual([])
  })
})

describe('saveDeckAt', () => {
  it('仍只写到根目录：路径只取 basename，不新增嵌套保存能力', async () => {
    const root = await tempDir()
    const saved = await saveDeckAt(root, 'nested/A_01.yml', 'deck')
    expect(saved).toEqual({ path: 'decks/A_01.yml' })
    expect(await readFile(join(root, 'A_01.yml'), 'utf8')).toBe('deck')
  })

  it('非法文件名仍然拒绝', async () => {
    const root = await tempDir()
    await expect(saveDeckAt(root, 'bad name.yml', 'deck')).rejects.toThrow('非法的阵容文件名')
  })
})
