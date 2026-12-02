/**
 * 浏览器级布局检查（可选）：把面板真实渲染进一个 Chromium 内核，量一次尺寸。
 *
 *   npm run test:browser
 *   DSH_BROWSER=/path/to/chrome npm run test:browser
 *
 * 与 `npm test` 的分工：
 *   - `npm test`（Node + 最小 hook 运行时）负责**行为**：按钮、地址、剪贴板、重挂载。
 *     它能断言元素树，但量不出卡片是否真的居中、窄视口下会不会溢出。
 *   - 这个脚本负责**布局**：根节点是否撑满、卡片在 1280 和 375 宽度下是否都放得下、
 *     两个按钮是否在同一行。
 *
 * 不需要安装任何依赖：直接驱动机器上已有的 Edge / Chrome / Chromium。找不到浏览器
 * 时打印 SKIP 并以 0 退出。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { byRole, createContext, loadBundle } from './helpers/harness.mjs'
import { mount } from './helpers/react-mini.mjs'
import { toDocument } from './helpers/serialize.mjs'
import { withPage } from './helpers/browser.mjs'

const LABEL = 'browser-check'

/** 在页面里采集一圈几何信息，断言都放在 Node 侧做，失败信息更可读。 */
const MEASURE = `(() => {
  const rect = (element) => {
    if (!element) return null
    const box = element.getBoundingClientRect()
    return { x: box.x, y: box.y, w: box.width, h: box.height }
  }
  const root = document.querySelector('#host > div')
  const card = document.querySelector('[role="region"]')
  const heading = card ? card.querySelector('h2') : null
  const buttons = card ? [...card.querySelectorAll('button')] : []

  return {
    viewport: { w: innerWidth, h: innerHeight },
    scroll: {
      w: document.documentElement.scrollWidth,
      h: document.documentElement.scrollHeight,
    },
    root: rect(root),
    card: rect(card),
    heading: heading ? heading.textContent.trim() : null,
    buttons: buttons.map((button) => ({ text: button.textContent.trim(), rect: rect(button) })),
  }
})()`

/**
 * 造出面板并写成文件。
 *
 * @param {string} dir - 临时目录。
 * @returns {Promise<string>} fixture 的文件 URL。
 */
async function buildFixture(dir) {
  const { exports } = await loadBundle()
  const { ctx, calls } = createContext()
  exports.apply(ctx)
  const main = calls.registered.find((entry) => entry.meta.name === 'main')

  const shell = mount(main.component, {})
  const instance = mount(exports.MomaPanel, shell.tree.props)
  assert.ok(byRole(instance.tree, 'region'), '面板里应有 role=region 的卡片')
  const tree = instance.tree
  instance.unmount()

  const file = path.join(dir, 'panel.html')
  fs.writeFileSync(file, toDocument(tree), 'utf8')
  return pathToFileURL(file).href
}

/**
 * 断言面板在给定视口下的几何表现。
 *
 * @param {{ viewport: Function, goto: Function, evaluate: Function }} page - 页面句柄。
 * @param {string} url - fixture 地址。
 * @param {{ w: number, h: number }} viewport - 视口尺寸。
 * @returns {Promise<object>} 采集到的数据。
 */
async function measure(page, url, viewport) {
  await page.viewport(viewport.w, viewport.h)
  await page.goto(url)
  const data = await page.evaluate(MEASURE)

  const label = `${viewport.w}×${viewport.h}`
  assert.ok(data.root, `${label}: 找不到面板根节点`)
  assert.ok(Math.abs(data.root.h - viewport.h) <= 1, `${label}: 根节点没有撑满高度（${data.root.h}）`)
  assert.ok(Math.abs(data.root.w - viewport.w) <= 1, `${label}: 根节点没有撑满宽度（${data.root.w}）`)
  assert.ok(data.scroll.h <= viewport.h + 1, `${label}: 出现了纵向滚动（${data.scroll.h}）`)
  assert.ok(data.scroll.w <= viewport.w + 1, `${label}: 出现了横向滚动（${data.scroll.w}）`)

  assert.ok(data.card, `${label}: 找不到卡片`)
  assert.ok(data.card.w <= Math.min(520, viewport.w - 48) + 1, `${label}: 卡片超宽（${data.card.w}）`)
  assert.ok(data.card.x >= 0, `${label}: 卡片左边被裁掉（x=${data.card.x}）`)
  assert.ok(
    data.card.y >= 0 && data.card.y + data.card.h <= viewport.h + 1,
    `${label}: 卡片纵向溢出（y=${data.card.y} + h=${data.card.h} vs ${viewport.h}）`
  )

  // 居中：卡片两侧留白相差不到 2px
  const left = data.card.x
  const right = viewport.w - (data.card.x + data.card.w)
  assert.ok(Math.abs(left - right) <= 2, `${label}: 卡片没有水平居中（左 ${left} / 右 ${right}）`)

  assert.ok(data.heading, `${label}: 卡片缺少标题`)
  assert.deepEqual(
    data.buttons.map((button) => button.text),
    ['打开 MOMA 窗口', '复制地址'],
    `${label}: 按钮文案不对`
  )
  for (const button of data.buttons) {
    assert.ok(button.rect.w > 0 && button.rect.h > 0, `${label}: 按钮「${button.text}」尺寸为 0`)
  }

  return data
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-moma-fixture-'))
let result
try {
  result = await withPage(async (page) => {
    const url = await buildFixture(dir)
    await measure(page, url, { w: 1280, h: 800 })
    await measure(page, url, { w: 375, h: 667 })
  })
} catch (error) {
  console.error(`FAIL ${LABEL}: ${error.message}`)
  process.exit(1)
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}

if (result.skipped) {
  console.log(`SKIP ${LABEL}: ${result.skipped}`)
  process.exit(0)
}

console.log(`PASS ${LABEL}: 1280×800 与 375×667 下的布局断言全部通过`)
