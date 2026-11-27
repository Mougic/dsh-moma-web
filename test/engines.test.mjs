/**
 * `engines.dsh` 声明的语义。
 *
 * 这组断言固定的是「README 说支持哪些 DSH 版本」这件事：区间一旦被改成
 * `^0.2.0` 之类的写法，预发布版本就会从支持范围里掉出去，而本机无论如何都
 * 测不出这种回归。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './helpers/harness.mjs'
import { compare, satisfies } from './helpers/semver.mjs'

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const range = pkg.engines.dsh

test('engines.dsh 接受范围内版本', () => {
  for (const version of ['0.2.0', '0.2.1', '0.2.99']) {
    assert.equal(satisfies(version, range), true, `${version} 应被 ${range} 接受`)
  }
})

test('engines.dsh 接受预发布版本', () => {
  // README 承诺：范围按 semver 判定并包含预发布版本
  assert.equal(satisfies('0.2.2-rc.5', range), true)
})

test('engines.dsh 拒绝范围外版本', () => {
  for (const version of ['0.1.9', '0.3.0', '1.0.0']) {
    assert.equal(satisfies(version, range), false, `${version} 不应被 ${range} 接受`)
  }
})

test('预发布版本低于同号正式版本', () => {
  assert.equal(compare('0.2.2-rc.5', '0.2.2'), -1)
  assert.equal(compare('0.2.2-rc.2', '0.2.2-rc.10'), -1, 'rc.10 应高于 rc.2')
  assert.equal(compare('0.2.2', '0.2.2'), 0)
})
