/**
 * 可选对照脚本：对着本地真实的 @deepseek-ai/cordis，确认本包的宿主半边满足
 * 「一个 Cordis 插件能被加载」的最小形状。
 *
 *   CORDIS_PATH=/path/to/node_modules/@deepseek-ai/cordis node test/install-sim.mjs
 *
 * 不做真实安装：那需要一份完整的 DSH profile。这里只验证模块形状与 Config 的
 * Standard Schema 契约——这两项是历史上真正出过错的地方。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fail, pass, readJson, requireEnv } from './helpers/optional.mjs'

const LABEL = 'install-sim'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const cordisPath = requireEnv('CORDIS_PATH', LABEL, '本地有一份 @deepseek-ai/cordis 目录')

const manifestPath = path.join(cordisPath, 'package.json')
if (!fs.existsSync(manifestPath)) fail(LABEL, `${manifestPath} 不存在，CORDIS_PATH 应指向包目录`)

const cordis = readJson(manifestPath, LABEL)
if (cordis.name !== '@deepseek-ai/cordis') fail(LABEL, `CORDIS_PATH 指向的是 ${cordis.name}`)

const host = await import(pathToFileURL(path.join(ROOT, 'index.js')).href)

if (host.name !== 'dsh-moma-web') fail(LABEL, `name 应为 dsh-moma-web，实际 ${host.name}`)
if (!Array.isArray(host.inject)) fail(LABEL, 'inject 必须是数组（可以是空数组）')
if (typeof host.apply !== 'function') fail(LABEL, 'apply 必须是函数')
if (!host.Config || !host.Config['~standard']) fail(LABEL, 'Config 必须实现 Standard Schema')

const validated = host.Config['~standard'].validate(undefined)
if (!validated || !validated.value) fail(LABEL, `Config 校验未返回 { value }：${JSON.stringify(validated)}`)

try {
  host.apply({ logger: { debug() {} } })
} catch (error) {
  fail(LABEL, `apply 在最小上下文里抛错：${error.message}`)
}

pass(LABEL, `对照 cordis ${cordis.version}，宿主半边形状与 Config 契约通过`)
