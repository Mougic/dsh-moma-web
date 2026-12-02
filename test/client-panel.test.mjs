/**
 * 面板行为：加载态、慢加载提示、失败提示、重试、外链与剪贴板。
 *
 * 时间相关用例统一用 `t.mock.timers` 推进，不 sleep；面板只通过
 * `setTimeout` 计时，所以不必伪造整个时钟。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { byRole, byType, createContext, createWindow, loadBundle, text } from './helpers/harness.mjs'
import { mount } from './helpers/react-mini.mjs'

/**
 * 走完整链路挂载面板：apply -> main 注册项 -> MomaPanel。
 *
 * 这样 URL 与时限的解析逻辑（`window.DSH_MOMA_WEB_*`）也一起被测到，而不是
 * 直接给组件塞常量。
 *
 * @param {object} [windowOverrides] - 注入到假 window 的全局变量。
 * @returns {Promise<{ instance: object, exports: object, window: object, t: Function }>}
 */
async function mountPanel(windowOverrides = {}) {
  const win = createWindow(windowOverrides)
  const { exports } = await loadBundle({ window: win })
  const { ctx, calls } = createContext()
  exports.apply(ctx)

  const main = calls.registered.find((entry) => entry.meta.name === 'main')
  const shell = mount(main.component, {})
  const instance = mount(exports.MomaPanel, shell.tree.props)
  return { instance, exports, window: win, t: shell.tree.props.t }
}

/** 当前状态机取值。 */
const statusOf = (instance) => instance.tree.props['data-moma-status']

/** 当前渲染里的 iframe。 */
const frameOf = (instance) => byType(instance.tree, 'iframe')[0]

/** 当前渲染里的失败提示层。 */
const noticeOf = (instance) => byRole(instance.tree, 'dialog')

/** 当前渲染里的慢加载提示条。 */
const bannerOf = (instance) => byRole(instance.tree, 'status')

test('初始加载默认地址，并给出加载提示', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()

  assert.equal(statusOf(instance), 'loading')
  assert.equal(frameOf(instance).props.src, 'https://moma.ke.com')
  assert.equal(frameOf(instance).props.title, 'MOMA')
  assert.match(text(instance.tree), /正在加载 MOMA/)
  assert.equal(noticeOf(instance), undefined)
  assert.equal(bannerOf(instance), undefined)
})

test('iframe 只申请必要权限', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()
  const frame = frameOf(instance)

  assert.match(frame.props.allow, /clipboard-write/)
  assert.match(frame.props.allow, /fullscreen/)
  for (const device of ['microphone', 'camera', 'display-capture']) {
    assert.ok(!frame.props.allow.includes(device), `不该把 ${device} 交给目标站点`)
  }
  assert.equal(frame.props.allowFullScreen, true)
  assert.equal(frame.props.referrerPolicy, 'strict-origin-when-cross-origin')
})

test('window.DSH_MOMA_WEB_URL 覆盖地址（去掉首尾空白）', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel({ DSH_MOMA_WEB_URL: '  https://moma.example.test/app  ' })
  assert.equal(frameOf(instance).props.src, 'https://moma.example.test/app')
})

test('空白或非字符串的地址覆盖会被忽略', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const blank = await mountPanel({ DSH_MOMA_WEB_URL: '   ' })
  assert.equal(frameOf(blank.instance).props.src, 'https://moma.ke.com')

  const wrongType = await mountPanel({ DSH_MOMA_WEB_URL: 42 })
  assert.equal(frameOf(wrongType.instance).props.src, 'https://moma.ke.com')
})

test('超过看门狗只提示变慢，不判定失败', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()

  t.mock.timers.tick(14999)
  assert.equal(statusOf(instance), 'loading')

  t.mock.timers.tick(1)
  assert.equal(statusOf(instance), 'slow')
  assert.equal(noticeOf(instance), undefined, '慢不等于失败，不该弹失败提示')

  const banner = bannerOf(instance)
  assert.ok(banner, '缺少慢加载提示条')
  assert.match(text(banner), /仍在加载/)
  const [openButton] = byType(banner, 'button')
  assert.equal(openButton.props.children, '在新标签页打开 MOMA')
  // slow 时不再有全屏遮罩（只有 loading 才遮），iframe 保持可交互
  assert.equal(frameOf(instance).props['aria-hidden'], undefined)
})

test('超过截止时间才显示完整的失败提示', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()

  t.mock.timers.tick(60000)
  assert.equal(statusOf(instance), 'blocked')

  const notice = noticeOf(instance)
  assert.ok(notice, '缺少失败提示层')
  assert.match(text(notice), /无法在面板内加载/)
  assert.equal(bannerOf(instance), undefined, '失败提示出现后不该再留着慢加载提示条')

  assert.deepEqual(
    byType(notice, 'button').map((button) => button.props.children),
    ['在新标签页打开 MOMA', '重试', '复制地址', '仍然继续']
  )

  const [code] = byType(notice, 'code')
  assert.equal(code.props.children, 'https://moma.ke.com', '提示里必须留一个可复制的地址')

  // 提示盖住 frame 之后，把 frame 移出 tab 序列
  const frame = frameOf(instance)
  assert.equal(frame.props.tabIndex, -1)
  assert.equal(frame.props['aria-hidden'], 'true')
})

test('失败提示的 aria 引用指向真实存在的节点', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()
  t.mock.timers.tick(60000)

  const notice = noticeOf(instance)
  const ids = byType(notice, (element) => Boolean(element.props && element.props.id)).map(
    (element) => element.props.id
  )
  assert.ok(ids.includes(notice.props['aria-labelledby']), 'aria-labelledby 指向了不存在的 id')
  assert.ok(ids.includes(notice.props['aria-describedby']), 'aria-describedby 指向了不存在的 id')
})

test('成功加载后不再误报，定时器也不再改变状态', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()

  // 第一次 load：还需要等 STABILIZE_MS 才会稳定为 ready
  frameOf(instance).props.onLoad()
  assert.equal(statusOf(instance), 'loading', '第一次 load 还在等待稳定窗口')

  // 再触发一次 load（模拟中间跳转）
  frameOf(instance).props.onLoad()
  assert.equal(statusOf(instance), 'redirecting', '第二次 load 明确进入 redirecting 状态')

  // 不再有新 load，等稳定窗口到期
  t.mock.timers.tick(5000)
  assert.equal(statusOf(instance), 'ready')
  assert.ok(!text(instance.tree).includes('正在加载 MOMA'))

  // 即使超时到期，ready 也不回退
  t.mock.timers.tick(60000)
  assert.equal(statusOf(instance), 'ready')
  assert.equal(noticeOf(instance), undefined)
})

test('iframe 报错立即判定失败', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()

  frameOf(instance).props.onError()
  assert.equal(statusOf(instance), 'blocked')
  assert.ok(noticeOf(instance))
})

test('「仍然继续」收起提示，iframe 恢复可交互', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()
  t.mock.timers.tick(60000)

  const continueButton = byType(noticeOf(instance), 'button')[3]
  assert.equal(continueButton.props.children, '仍然继续')
  continueButton.props.onClick()

  // 判定没变，只是用户选择继续用——否则误判时可用页面会被永久盖住
  assert.equal(statusOf(instance), 'blocked')
  assert.equal(noticeOf(instance), undefined)

  const frame = frameOf(instance)
  assert.equal(frame.props['aria-hidden'], undefined)
  assert.equal(frame.props.tabIndex, undefined)

  // 重新加载会把"继续使用"的选择一并清掉
  t.mock.timers.tick(0)
  assert.equal(noticeOf(instance), undefined)
})

test('重试会重新挂载 iframe 并重新计时', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel()

  t.mock.timers.tick(60000)
  const before = frameOf(instance).props.key
  const retryButton = byType(noticeOf(instance), 'button')[1]

  retryButton.props.onClick()
  assert.equal(statusOf(instance), 'loading')
  assert.equal(noticeOf(instance), undefined)
  assert.equal(frameOf(instance).props.key, before + 1, '重试必须换 key，iframe 才会真正重新加载')

  // 重新计时：慢 -> 失败
  t.mock.timers.tick(15000)
  assert.equal(statusOf(instance), 'slow')
  t.mock.timers.tick(45000)
  assert.equal(statusOf(instance), 'blocked')
})

test('在新标签页打开只调用一次 window.open，且带 noopener', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance, window } = await mountPanel()
  t.mock.timers.tick(60000)

  byType(noticeOf(instance), 'button')[0].props.onClick()

  assert.equal(window.opened.length, 1, '不该为了绕弹窗拦截而连开两次')
  assert.equal(window.opened[0].url, 'https://moma.ke.com')
  assert.equal(window.opened[0].target, '_blank')
  assert.match(window.opened[0].features, /noopener/)
  assert.match(window.opened[0].features, /noreferrer/)
})

test('弹窗被拦截时不把顶层文档导航走', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const navigated = []
  const { instance } = await mountPanel({
    open: () => null,
    top: { location: { assign: (url) => navigated.push(url) } },
    location: { assign: (url) => navigated.push(url) },
  })
  t.mock.timers.tick(60000)

  byType(noticeOf(instance), 'button')[0].props.onClick()
  assert.deepEqual(navigated, [], '拦截后跳转会连同整个 DSH 应用一起离开')
  // 地址仍然留在提示里，可以手动打开
  assert.equal(byType(noticeOf(instance), 'code')[0].props.children, 'https://moma.ke.com')
})

test('复制地址写入剪贴板并短暂回显"已复制"', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const written = []
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: (value) => (written.push(value), Promise.resolve()) } },
  })

  try {
    const { instance } = await mountPanel()
    t.mock.timers.tick(60000)

    byType(noticeOf(instance), 'button')[2].props.onClick()
    await new Promise((resolve) => setImmediate(resolve))

    assert.deepEqual(written, ['https://moma.ke.com'])
    assert.equal(byType(noticeOf(instance), 'button')[2].props.children, '已复制')

    t.mock.timers.tick(2000)
    assert.equal(byType(noticeOf(instance), 'button')[2].props.children, '复制地址')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else delete globalThis.navigator
  }
})

test('剪贴板不可用时点击不报错', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })

  try {
    const { instance } = await mountPanel()
    t.mock.timers.tick(60000)
    const copyButton = byType(noticeOf(instance), 'button')[2]
    assert.doesNotThrow(() => copyButton.props.onClick())
    assert.equal(byType(noticeOf(instance), 'button')[2].props.children, '复制地址')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else delete globalThis.navigator
  }
})

test('window 覆盖两个时限，且非法值回落到默认', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fast = await mountPanel({ DSH_MOMA_WEB_WATCHDOG_MS: 1000, DSH_MOMA_WEB_BLOCKED_MS: 5000 })
  t.mock.timers.tick(1000)
  assert.equal(statusOf(fast.instance), 'slow')
  t.mock.timers.tick(4000)
  assert.equal(statusOf(fast.instance), 'blocked')

  const invalid = await mountPanel({ DSH_MOMA_WEB_WATCHDOG_MS: 0, DSH_MOMA_WEB_BLOCKED_MS: -5 })
  t.mock.timers.tick(14999)
  assert.equal(statusOf(invalid.instance), 'loading')
  t.mock.timers.tick(1)
  assert.equal(statusOf(invalid.instance), 'slow')
})

test('截止时间早于看门狗时自动顺延，避免两个提示同时出现', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { instance } = await mountPanel({ DSH_MOMA_WEB_WATCHDOG_MS: 10000, DSH_MOMA_WEB_BLOCKED_MS: 2000 })

  t.mock.timers.tick(10000)
  assert.equal(statusOf(instance), 'slow')
  t.mock.timers.tick(1000)
  assert.equal(statusOf(instance), 'blocked')
})

test('没有注入文案时回落到键名而不是崩溃', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { exports } = await loadBundle()
  // 组件在缺少 t 时用 `(key) => key` 兜底
  const instance = mount(exports.MomaPanel, {})
  assert.equal(statusOf(instance), 'loading')
  assert.match(text(instance.tree), /loading/)
  assert.equal(frameOf(instance).props.src, 'https://moma.ke.com')
})
