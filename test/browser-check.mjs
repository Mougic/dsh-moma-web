/**
 * 浏览器级布局检查（可选）：把面板真实渲染进一个 Chromium 内核，量一次尺寸。
 *
 *   npm run test:browser
 *   DSH_BROWSER=/path/to/chrome npm run test:browser
 *
 * 与 `npm test` 的分工：
 *   - `npm test`（Node + 最小 hook 运行时）负责**行为**：状态机、按钮、计时、重挂载。
 *     它能断言元素树，但量不出 `flex` 是否真的撑开、覆盖层是否真的居中。
 *   - 这个脚本负责**布局**：根节点是否撑满、iframe 有没有塌成 0 高、加载层是不是
 *     `pointer-events: none`、失败提示卡在 1280 和 375 宽度下是否都放得下。
 *
 * 不需要安装任何依赖：直接驱动机器上已有的 Edge / Chrome / Chromium。找不到浏览器
 * 时打印 SKIP 并以 0 退出。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { byRole, byType, createContext, loadBundle } from './helpers/harness.mjs'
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
  const style = (element) => (element ? getComputedStyle(element) : null)
  const root = document.querySelector('#host > div')
  const frame = document.querySelector('iframe')
  const loading = document.querySelector('[data-moma-loading]')
  const notice = document.querySelector('[data-moma-notice]')
  const dot = document.querySelector('.dsh-moma-dot')
  const card = notice ? notice.firstElementChild : null
  const topAtCenter = document.elementFromPoint(innerWidth / 2, innerHeight / 2)

  return {
    viewport: { w: innerWidth, h: innerHeight },
    scroll: {
      w: document.documentElement.scrollWidth,
      h: document.documentElement.scrollHeight,
    },
    root: rect(root),
    frame: rect(frame),
    loading: loading ? { ...rect(loading), pointerEvents: style(loading).pointerEvents } : null,
    dotAnimation: dot ? style(dot).animationName : null,
    notice: notice
      ? {
          rect: rect(notice),
          card: rect(card),
          coversCenter: Boolean(topAtCenter && topAtCenter.closest('[data-moma-notice]')),
        }
      : null,
    buttons: notice ? [...notice.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
  }
})()`

/**
 * 造出三种状态的面板并写成文件。
 *
 * iframe 的 `src` 被改写成 `about:blank`：这里量的是布局，不是网络。
 *
 * @param {string} dir - 临时目录。
 * @returns {Promise<Record<string, string>>} 状态名到文件 URL 的映射。
 */
async function buildFixtures(dir) {
  const { exports } = await loadBundle()
  const { ctx, calls } = createContext()
  exports.apply(ctx)
  const main = calls.registered.find((entry) => entry.meta.name === 'main')

  const shell = mount(main.component, {})
  const instance = mount(exports.MomaPanel, shell.tree.props)

  const loadingTree = instance.tree

  // 失败态：直接触发 error，不必等 30 秒
  byType(instance.tree, 'iframe')[0].props.onError()
  const blockedTree = instance.tree

  // 收起提示后的状态：点「仍然继续」
  byType(byRole(instance.tree, 'dialog'), 'button')[3].props.onClick()
  const dismissedTree = instance.tree

  // 面板挂了 12s / 30s 两个真实定时器，不清理会让脚本多等半分钟才退出
  instance.unmount()

  const fixtures = { loading: loadingTree, blocked: blockedTree, dismissed: dismissedTree }
  const urls = {}
  for (const [name, tree] of Object.entries(fixtures)) {
    const file = path.join(dir, `${name}.html`)
    fs.writeFileSync(file, toDocument(tree, { iframeSrc: 'about:blank' }), 'utf8')
    urls[name] = pathToFileURL(file).href
  }
  return urls
}

/**
 * 断言面板在给定视口下的几何表现。
 *
 * @param {{ goto: Function, viewport: Function, evaluate: Function }} page - 页面句柄。
 * @param {string} url - fixture 地址。
 * @param {{ w: number, h: number }} viewport - 视口尺寸。
 * @param {'loading' | 'blocked' | 'dismissed'} state - 期望的状态。
 * @returns {Promise<object>} 采集到的数据。
 */
async function measure(page, url, viewport, state) {
  await page.viewport(viewport.w, viewport.h)
  await page.goto(url)
  const data = await page.evaluate(MEASURE)

  const label = `${state} @ ${viewport.w}×${viewport.h}`
  assert.ok(data.root, `${label}: 找不到面板根节点`)
  assert.ok(Math.abs(data.root.h - viewport.h) <= 1, `${label}: 根节点没有撑满高度（${data.root.h}）`)
  assert.ok(Math.abs(data.root.w - viewport.w) <= 1, `${label}: 根节点没有撑满宽度（${data.root.w}）`)
  assert.ok(data.scroll.h <= viewport.h + 1, `${label}: 出现了纵向滚动（${data.scroll.h}）`)
  assert.ok(data.scroll.w <= viewport.w + 1, `${label}: 出现了横向滚动（${data.scroll.w}）`)

  assert.ok(data.frame, `${label}: 找不到 iframe`)
  assert.ok(data.frame.h > 0, `${label}: iframe 高度塌成 0`)
  assert.ok(
    Math.abs(data.frame.h - data.root.h) <= 1,
    `${label}: iframe 没有吃掉剩余高度（frame ${data.frame.h} vs root ${data.root.h}）`
  )

  if (state === 'loading') {
    assert.ok(data.loading, `${label}: 缺少加载提示层`)
    assert.equal(data.loading.pointerEvents, 'none', `${label}: 加载层会挡住 iframe 的指针事件`)
    assert.ok(
      Math.abs(data.loading.h - data.frame.h) <= 1 && Math.abs(data.loading.w - data.frame.w) <= 1,
      `${label}: 加载层没有盖住 iframe`
    )
    assert.equal(data.dotAnimation, 'dsh-moma-pulse', `${label}: 加载点没有在动（animation-name 未生效）`)
    assert.equal(data.notice, null, `${label}: 加载中不该出现失败提示`)
  }

  if (state === 'blocked') {
    assert.ok(data.notice, `${label}: 缺少失败提示层`)
    assert.ok(
      Math.abs(data.notice.rect.h - viewport.h) <= 1 && Math.abs(data.notice.rect.w - viewport.w) <= 1,
      `${label}: 失败提示没有铺满面板`
    )
    assert.equal(data.notice.coversCenter, true, `${label}: 面板中心点不在提示层内（层级或被压住）`)
    assert.deepEqual(data.buttons, ['在新标签页打开 MOMA', '重试', '复制地址', '仍然继续'], `${label}: 操作按钮不对`)
    assert.ok(data.notice.card.w <= Math.min(520, viewport.w - 48) + 1, `${label}: 提示卡超宽（${data.notice.card.w}）`)
    assert.ok(data.notice.card.y >= 0, `${label}: 提示卡顶部被裁掉（y=${data.notice.card.y}）`)
    assert.ok(
      data.notice.card.y + data.notice.card.h <= viewport.h + 1,
      `${label}: 提示卡底部溢出（${data.notice.card.y + data.notice.card.h} > ${viewport.h}）`
    )
  }

  if (state === 'dismissed') {
    assert.equal(data.notice, null, `${label}: 收起后提示层仍在`)
    assert.equal(data.loading, null, `${label}: 收起后仍显示加载层`)
    assert.ok(data.frame.h > 0, `${label}: 收起后 iframe 不可见`)
  }

  return data
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-moma-fixture-'))
let result
try {
  result = await withPage(async (page) => {
    const urls = await buildFixtures(dir)
    await measure(page, urls.loading, { w: 1280, h: 800 }, 'loading')
    await measure(page, urls.blocked, { w: 1280, h: 800 }, 'blocked')
    await measure(page, urls.dismissed, { w: 1280, h: 800 }, 'dismissed')
    await measure(page, urls.blocked, { w: 375, h: 667 }, 'blocked')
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
