/**
 * 可选对照脚本：用真实的 @deepseek-ai/dsh-app-boot 版本校验 engines.dsh。
 *
 *   APP_BOOT=/path/to/node_modules/@deepseek-ai/dsh-app-boot node test/engines-check.mjs
 *
 * 主测试套件里的 engines.test.mjs 只固定声明的语义；这里回答的是另一个问题：
 * 本机这份 DSH 到底会不会被接受。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fail, pass, readJson, requireEnv } from './helpers/optional.mjs'
import { satisfies } from './helpers/semver.mjs'

const LABEL = 'engines-check'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const appBootPath = requireEnv('APP_BOOT', LABEL, '本地有一份 @deepseek-ai/dsh-app-boot 目录')

const manifestPath = path.join(appBootPath, 'package.json')
if (!fs.existsSync(manifestPath)) fail(LABEL, `${manifestPath} 不存在，APP_BOOT 应指向包目录`)

const boot = readJson(manifestPath, LABEL)
const pkg = readJson(path.join(ROOT, 'package.json'), LABEL)
const range = pkg.engines.dsh

let accepted
try {
  accepted = satisfies(boot.version, range)
} catch (error) {
  fail(LABEL, `无法解析 ${boot.name}@${boot.version}：${error.message}`)
}

if (!accepted) fail(LABEL, `${boot.name}@${boot.version} 不在 engines.dsh (${range}) 范围内`)

pass(LABEL, `${boot.name}@${boot.version} 落在 ${range} 之内`)
