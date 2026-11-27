/**
 * 浏览器半边的注册契约：字典、main 面板、sidebar 行。
 *
 * 侧栏入口和面板用同一个 id 关联——这是点击图标能打开面板的唯一原因，也是最
 * 容易被一次「顺手重命名」弄坏的地方。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createContext, loadBundle } from './helpers/harness.mjs'
import { mount } from './helpers/react-mini.mjs'

test('bundle 用固定 id 向宿主登记', async () => {
  const { definition } = await loadBundle()
  assert.equal(definition.id, 'dsh-moma-web')
  assert.equal(typeof definition.factory, 'function')
})

test('只依赖 slots 与 locale 两个服务', async () => {
  const { exports } = await loadBundle()
  assert.deepEqual(exports.inject, ['slots', 'locale'])
  assert.equal(exports.PANEL_ID, 'moma')
  assert.equal(exports.NS, 'dsh-moma-web')
})

test('apply 注册字典、面板与侧栏行', async () => {
  const { exports } = await loadBundle()
  const { ctx, calls } = createContext()
  exports.apply(ctx)

  assert.deepEqual(calls.injected, ['main', 'sidebar.panellist'])
  assert.deepEqual(calls.bound, ['dsh-moma-web'])

  assert.equal(calls.dictionaries.length, 1)
  const [dictionary] = calls.dictionaries
  assert.equal(dictionary.ns, 'dsh-moma-web')
  assert.deepEqual(
    Object.keys(dictionary.dict.zh).sort(),
    Object.keys(dictionary.dict.en).sort(),
    '中英文案的键必须一一对应'
  )
  assert.equal(dictionary.dict.zh.panel, 'MOMA')

  const main = calls.registered.find((entry) => entry.meta.name === 'main')
  assert.ok(main, '缺少 main 面板注册')
  assert.equal(main.meta.key, 'moma')
  assert.equal(main.meta.locale, 'dsh-moma-web')

  const row = calls.registered.find((entry) => entry.meta.name === 'sidebar.panellist')
  assert.ok(row, '缺少侧栏行注册')
  assert.equal(row.meta.id, 'moma')
  assert.equal(row.meta.order, 30)
  assert.equal(row.meta.locale, 'dsh-moma-web')
  assert.equal(row.meta.label(), 'MOMA')
  assert.equal(row.component, exports.MomaPanelIcon)
})

test('侧栏 id 与面板 key 相同，点击才会打开面板', async () => {
  const { exports } = await loadBundle()
  const { ctx, calls } = createContext()
  exports.apply(ctx)

  const main = calls.registered.find((entry) => entry.meta.name === 'main')
  const row = calls.registered.find((entry) => entry.meta.name === 'sidebar.panellist')
  assert.equal(main.meta.key, row.meta.id)
  assert.equal(main.meta.key, exports.PANEL_ID)
})

test('侧栏文案随语言切换', async () => {
  const { exports } = await loadBundle()
  const { ctx, calls } = createContext({ language: 'en' })
  exports.apply(ctx)
  const row = calls.registered.find((entry) => entry.meta.name === 'sidebar.panellist')
  assert.equal(row.meta.label(), 'MOMA')
})

test('main 注册的组件把 URL 与两个时限传给面板', async () => {
  const { exports } = await loadBundle({
    window: { DSH_MOMA_WEB_URL: 'https://moma.example.test', DSH_MOMA_WEB_WATCHDOG_MS: 5000 },
  })
  const { ctx, calls } = createContext()
  exports.apply(ctx)

  const main = calls.registered.find((entry) => entry.meta.name === 'main')
  const shell = mount(main.component, {})
  assert.equal(shell.tree.type, exports.MomaPanel)
  assert.equal(shell.tree.props.url, 'https://moma.example.test')
  assert.equal(shell.tree.props.watchdogMs, 5000)
  assert.equal(shell.tree.props.blockedMs, 30000)
  assert.equal(typeof shell.tree.props.t, 'function')
})
