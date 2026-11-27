/**
 * 侧栏图标：尺寸、无障碍属性，以及内联 data URL 与 package 里那张图的一致性。
 *
 * 图标在 client.js 里是内联的（侧栏资源解析没有稳定约定），assets/icon.png 只
 * 用于清单导出。两份必须同步，否则改了图却不改内联，侧栏会一直是旧图标。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, loadBundle } from './helpers/harness.mjs'

const PNM_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

test('默认按 18px 绘制，可被 size 覆盖', async () => {
  const { exports } = await loadBundle()
  const icon = exports.MomaPanelIcon({})
  assert.equal(icon.type, 'img')
  assert.equal(icon.props.width, 18)
  assert.equal(icon.props.height, 18)
  assert.equal(icon.props.style.width, '18px')
  assert.equal(icon.props.style.height, '18px')

  const large = exports.MomaPanelIcon({ size: 24 })
  assert.equal(large.props.width, 24)
  assert.equal(large.props.style.height, '24px')
})

test('尺寸只接受数字，其他值回落到 18', async () => {
  const { exports } = await loadBundle()
  assert.equal(exports.MomaPanelIcon({ size: '30' }).props.width, 18)
  assert.equal(exports.MomaPanelIcon({ size: Number.NaN }).props.width, 18)
})

test('图标是装饰性的，不参与拖拽', async () => {
  const { exports } = await loadBundle()
  const icon = exports.MomaPanelIcon({})
  // 行的可见文案由宿主提供，图片再念一遍只会重复
  assert.equal(icon.props.alt, '')
  assert.equal(icon.props.draggable, false)
  assert.equal(icon.props.style.objectFit, 'contain')
})

test('选中态不透明，未选中略微收一档', async () => {
  const { exports } = await loadBundle()
  assert.equal(exports.MomaPanelIcon({ active: true }).props.style.opacity, 1)
  assert.equal(exports.MomaPanelIcon({ active: false }).props.style.opacity, 0.92)
})

test('内联的是压缩后的 PNG，体积在预算内', async () => {
  const { exports } = await loadBundle()
  const src = exports.MomaPanelIcon({}).props.src
  assert.match(src, /^data:image\/png;base64,/)

  const bytes = Buffer.from(src.split(',')[1], 'base64')
  assert.deepEqual([...bytes.subarray(0, 8)], PNM_SIGNATURE, '内联数据不是 PNG')
  // 侧栏按 18px 渲染，一张 256×256 的 39KB 原图会把 bundle 撑大一倍
  assert.ok(bytes.length <= 20 * 1024, `内联图标 ${bytes.length} 字节，超出 20KB 预算`)
})

test('内联数据与 assets/icon.png 完全一致', async () => {
  const { exports } = await loadBundle()
  const src = exports.MomaPanelIcon({}).props.src
  const inlined = Buffer.from(src.split(',')[1], 'base64')
  const packaged = fs.readFileSync(path.join(ROOT, 'assets', 'icon.png'))
  assert.ok(inlined.equals(packaged), 'assets/icon.png 与 client.js 内联的图标不同步')
})
