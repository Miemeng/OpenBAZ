// 极简 Markdown → HTML（教程页专用，不引第三方依赖）。
//
// 支持：标题、段落、无序 / 有序列表、围栏代码块、行内代码、粗体、链接、分隔线、引用、管道表格。
// 先整体 HTML 转义再拼标签，教程内容来自仓库自身的 `tutorial/*.md`，不存在外部输入。
//
// 不支持（教程里也没用到）：图片、嵌套列表、任务列表、脚注、HTML 内联。

function escapeHtml(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
}

/** 行内语法：代码 → 粗体 → 链接 */
function inline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/gu, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/gu, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/gu, '<a href="$2">$1</a>')
}

/** 一张表：`| a | b |` + 分隔行 + 数据行 */
function renderTable(rows: readonly string[]): string {
  const split = (row: string): string[] => {
    const cells = row.split('|').map((cell) => cell.trim())
    if (cells[0] === '') cells.shift()
    if (cells[cells.length - 1] === '') cells.pop()
    return cells
  }
  const header = split(rows[0] ?? '')
  const body = rows.slice(2)
  const head = header.map((cell) => `<th>${inline(cell)}</th>`).join('')
  const lines = body.map((row) => `<tr>${split(row).map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`)
  return `<table><thead><tr>${head}</tr></thead><tbody>${lines.join('')}</tbody></table>`
}

/** 判断某行是否为表格分隔行（`|---|---|` / `|:--|--:|`） */
function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}/u.test(line) && line.includes('|')
}

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n/gu, '\n').split('\n')
  const out: string[] = []
  let index = 0

  const isBlank = (line: string): boolean => line.trim() === ''

  while (index < lines.length) {
    const line = lines[index] ?? ''

    if (isBlank(line)) {
      index += 1
      continue
    }

    // 围栏代码块
    const fence = /^\s*```/u.exec(line)
    if (fence !== null) {
      const buffer: string[] = []
      index += 1
      while (index < lines.length && !/^\s*```/u.test(lines[index] ?? '')) {
        buffer.push(lines[index] ?? '')
        index += 1
      }
      index += 1 // 跳过收尾 ```
      out.push(`<pre><code>${escapeHtml(buffer.join('\n'))}</code></pre>`)
      continue
    }

    // 标题
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line)
    if (heading !== null) {
      const level = heading[1]?.length ?? 1
      out.push(`<h${String(level)}>${inline(heading[2] ?? '')}</h${String(level)}>`)
      index += 1
      continue
    }

    // 分隔线
    if (/^\s*---+\s*$/u.test(line)) {
      out.push('<hr />')
      index += 1
      continue
    }

    // 管道表格
    if (line.includes('|') && isTableSeparator(lines[index + 1] ?? '')) {
      const rows: string[] = []
      while (index < lines.length && (lines[index] ?? '').includes('|')) {
        rows.push(lines[index] ?? '')
        index += 1
      }
      out.push(renderTable(rows))
      continue
    }

    // 引用
    if (/^\s*>\s?/u.test(line)) {
      const buffer: string[] = []
      while (index < lines.length && /^\s*>\s?/u.test(lines[index] ?? '')) {
        buffer.push((lines[index] ?? '').replace(/^\s*>\s?/u, ''))
        index += 1
      }
      out.push(`<blockquote><p>${inline(buffer.join(' '))}</p></blockquote>`)
      continue
    }

    // 无序列表
    if (/^\s*[-*]\s+/u.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*[-*]\s+/u.test(lines[index] ?? '')) {
        items.push(`<li>${inline((lines[index] ?? '').replace(/^\s*[-*]\s+/u, ''))}</li>`)
        index += 1
      }
      out.push(`<ul>${items.join('')}</ul>`)
      continue
    }

    // 有序列表
    if (/^\s*\d+\.\s+/u.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*\d+\.\s+/u.test(lines[index] ?? '')) {
        items.push(`<li>${inline((lines[index] ?? '').replace(/^\s*\d+\.\s+/u, ''))}</li>`)
        index += 1
      }
      out.push(`<ol>${items.join('')}</ol>`)
      continue
    }

    // 段落（连续非空行合并）
    const buffer: string[] = []
    while (index < lines.length && !isBlank(lines[index] ?? '')) {
      const next = lines[index] ?? ''
      if (/^(#{1,6})\s+|^\s*```|^\s*[-*]\s+|^\s*\d+\.\s+|^\s*>/u.test(next) || next.includes('|')) break
      buffer.push(next)
      index += 1
    }
    if (buffer.length > 0) {
      out.push(`<p>${inline(buffer.join(' '))}</p>`)
    } else {
      // 兜底：无法识别的行按普通文本输出，避免死循环
      out.push(`<p>${inline(line)}</p>`)
      index += 1
    }
  }

  return out.join('\n')
}
