/**
 * 面板行为：独立窗口、地址覆盖、剪贴板。
 *
 * 面板不再内嵌 iframe —— moma 的登录态依赖 SameSite=Lax 的 `lianjia_ssid`，
 * 跨站 iframe 拿不到它，登录会一直重定向。这些用例锁住"只给出口、不嵌入"
 * 这个契约，避免以后有人把 iframe 加回来又把登录弄坏。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { byRole, byType, createContext, createWindow, loadBundle, text } from './helpers/harness.mjs'
import { mount } from './helpers/react-mini.mjs'

/**
 * 走完整链路挂载面板：apply -> main 注册项 -> MomaPanel。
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

/** 面板主体。 */
const panelOf = (instance) => instance.tree

/** 卡片里的按钮，按出现顺序。 */
const buttonsOf = (instance) => byType(instance.tree, 'button')

test('面板不嵌入 iframe，只给出独立窗口入口', async () => {
  const { instance } = await mountPanel()

  assert.deepEqual(byType(instance.tree, 'iframe'), [], '不该再把站点塞进跨站 iframe')
  assert.equal(panelOf(instance).props['data-moma-mode'], 'window')

  const body = text(instance.tree)
  assert.match(body, /独立窗口/)
  assert.match(body, /lianjia_ssid/, '说明里要点出真正的原因，否则用户会以为是加载慢')

  assert.deepEqual(
    buttonsOf(instance).map((button) => button.props.children),
    ['打开 MOMA 窗口', '复制地址']
  )
  assert.equal(byType(instance.tree, 'code')[0].props.children, 'https://moma.ke.com')
})

test('主按钮在固定名字的独立窗口里打开 MOMA', async () => {
  const { instance, window } = await mountPanel()

  buttonsOf(instance)[0].props.onClick()

  assert.equal(window.opened.length, 1)
  assert.equal(window.opened[0].url, 'https://moma.ke.com')
  assert.equal(window.opened[0].target, 'dsh-moma-window', '固定名字才会复用同一个窗口')
  assert.match(window.opened[0].features, /noopener/)
  assert.match(window.opened[0].features, /noreferrer/)
})

test('重复点击复用同一个窗口名，不会越开越多', async () => {
  const { instance, window } = await mountPanel()

  buttonsOf(instance)[0].props.onClick()
  buttonsOf(instance)[0].props.onClick()

  assert.equal(window.opened.length, 2)
  assert.equal(window.opened[0].target, window.opened[1].target)
})

test('弹窗被拦截时不把顶层文档导航走', async () => {
  const navigated = []
  const { instance } = await mountPanel({
    open: () => null,
    top: { location: { assign: (url) => navigated.push(url) } },
    location: { assign: (url) => navigated.push(url) },
  })

  buttonsOf(instance)[0].props.onClick()

  assert.deepEqual(navigated, [], '拦截后跳转会连同整个 DSH 应用一起离开')
  assert.equal(byType(instance.tree, 'code')[0].props.children, 'https://moma.ke.com')
})

test('window.DSH_MOMA_WEB_URL 覆盖地址（去掉首尾空白）', async () => {
  const { instance } = await mountPanel({ DSH_MOMA_WEB_URL: '  https://moma.example.test/app  ' })
  assert.equal(byType(instance.tree, 'code')[0].props.children, 'https://moma.example.test/app')
})

test('空白或非字符串的地址覆盖会被忽略', async () => {
  const blank = await mountPanel({ DSH_MOMA_WEB_URL: '   ' })
  assert.equal(byType(blank.instance.tree, 'code')[0].props.children, 'https://moma.ke.com')

  const wrongType = await mountPanel({ DSH_MOMA_WEB_URL: 42 })
  assert.equal(byType(wrongType.instance.tree, 'code')[0].props.children, 'https://moma.ke.com')
})

test('卡片用 aria-labelledby 指向真实存在的标题', async () => {
  const { instance } = await mountPanel()

  const region = byRole(instance.tree, 'region')
  assert.ok(region, '缺少带 role=region 的卡片')
  const ids = byType(instance.tree, (element) => Boolean(element.props && element.props.id)).map(
    (element) => element.props.id
  )
  assert.ok(ids.includes(region.props['aria-labelledby']), 'aria-labelledby 指向了不存在的 id')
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

    buttonsOf(instance)[1].props.onClick()
    await new Promise((resolve) => setImmediate(resolve))

    assert.deepEqual(written, ['https://moma.ke.com'])
    assert.equal(buttonsOf(instance)[1].props.children, '已复制')

    t.mock.timers.tick(2000)
    assert.equal(buttonsOf(instance)[1].props.children, '复制地址')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else delete globalThis.navigator
  }
})

test('剪贴板不可用时点击不报错', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })

  try {
    const { instance } = await mountPanel()
    assert.doesNotThrow(() => buttonsOf(instance)[1].props.onClick())
    assert.equal(buttonsOf(instance)[1].props.children, '复制地址')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else delete globalThis.navigator
  }
})

test('没有注入文案时回落到键名而不是崩溃', async () => {
  const { exports } = await loadBundle()
  const instance = mount(exports.MomaPanel, {})
  const body = text(instance.tree)
  assert.match(body, /cardTitle/)
  assert.match(body, /openWindow/)
  assert.equal(byType(instance.tree, 'code')[0].props.children, 'https://moma.ke.com')
})
