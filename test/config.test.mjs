/**
 * 宿主侧配置 schema 的 Standard Schema 行为。
 *
 * DSH 用 `Config['~standard'].validate(value)` 校验插件行，所以这层接口的返回
 * 形状（`{ value }` 或 `{ issues }`）比校验规则本身更关键——返回错形状会让整行
 * 插件在加载时报错。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../schema.js'

test('Config 是一个 Standard Schema', () => {
  const schema = object({})
  assert.equal(schema['~standard'].version, 1)
  assert.equal(typeof schema['~standard'].validate, 'function')
})

test('空 schema 接受任意输入并保留未知键', () => {
  const schema = object({})
  assert.deepEqual(schema['~standard'].validate({ extra: 1 }).value, { extra: 1 })
  assert.deepEqual(schema['~standard'].validate(undefined).value, {})
})

test('字段缺失时回落到默认值', () => {
  const schema = object({ enabled: { type: 'boolean', default: true } })
  assert.deepEqual(schema['~standard'].validate({}).value, { enabled: true })
  assert.deepEqual(schema['~standard'].validate(undefined).value, { enabled: true })
  assert.deepEqual(schema['~standard'].validate(null).value, { enabled: true })
})

test('显式值覆盖默认值', () => {
  const schema = object({ enabled: { type: 'boolean', default: true } })
  assert.deepEqual(schema['~standard'].validate({ enabled: false }).value, { enabled: false })
})

test('类型不符时返回 issues 而不是抛错', () => {
  const schema = object({ enabled: { type: 'boolean', default: true } })
  const result = schema['~standard'].validate({ enabled: 'yes' })
  assert.ok(result.issues, '应当返回 issues')
  assert.equal(result.issues.length, 1)
  assert.deepEqual(result.issues[0].path, ['enabled'])
  assert.match(result.issues[0].message, /expected boolean but got string/)
  assert.equal(result.value, undefined)
})

test('number 字段拒绝 NaN 与 Infinity', () => {
  const schema = object({ ms: { type: 'number', default: 10 } })
  assert.ok(schema['~standard'].validate({ ms: Number.NaN }).issues)
  assert.ok(schema['~standard'].validate({ ms: Number.POSITIVE_INFINITY }).issues)
  assert.deepEqual(schema['~standard'].validate({ ms: 20 }).value, { ms: 20 })
})

test('数组输入按空对象处理，避免把数组当配置', () => {
  const schema = object({ enabled: { type: 'boolean', default: true } })
  assert.deepEqual(schema['~standard'].validate([]).value, { enabled: true })
})

test('宿主半边可以被最小上下文加载', async () => {
  const host = await import('../index.js')
  assert.equal(host.name, 'dsh-moma-web')
  assert.deepEqual(host.inject, [])
  assert.deepEqual(host.Config['~standard'].validate({}).value, {})

  const logs = []
  host.apply({ logger: { debug: (message) => logs.push(message) } })
  assert.equal(logs.length, 1)
  assert.match(logs[0], /host half/)
})

test('宿主半边在没有 logger 时也不崩', async () => {
  const host = await import('../index.js')
  assert.doesNotThrow(() => host.apply({}))
})
