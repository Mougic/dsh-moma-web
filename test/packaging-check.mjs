/**
 * 可选对照脚本：检查一份已安装进 profile 的副本是否完整。
 *
 *   PACKAGE_ROOT=/path/to/profile/node_modules/dsh-moma-web node test/packaging-check.mjs
 *
 * 用 `dsh plugin add` 装过之后跑它，能立刻发现「清单里声明了、包里却没带上」的
 * 文件——这类问题只有在真实安装后才会暴露。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fail, pass, readJson, requireEnv } from './helpers/optional.mjs'

const LABEL = 'packaging-check'
const packageRoot = requireEnv('PACKAGE_ROOT', LABEL, '已把本包装进某个 DSH profile')

const manifestPath = path.join(packageRoot, 'package.json')
if (!fs.existsSync(manifestPath)) fail(LABEL, `${manifestPath} 不存在，PACKAGE_ROOT 应指向包根目录`)

const installed = readJson(manifestPath, LABEL)
if (installed.name !== 'dsh-moma-web') fail(LABEL, `PACKAGE_ROOT 指向的是 ${installed.name}`)

for (const entry of installed.files || []) {
  const target = path.join(packageRoot, entry)
  if (!fs.existsSync(target)) fail(LABEL, `清单声明了 ${entry}，安装目录里却没有`)
}

const exportsMap = installed.exports || {}
for (const [key, target] of Object.entries(exportsMap)) {
  if (!fs.existsSync(path.join(packageRoot, target))) fail(LABEL, `exports["${key}"] -> ${target} 缺失`)
}

if (!installed.dsh || !installed.dsh.bundle || !installed.dsh.client) {
  fail(LABEL, '安装副本缺少 dsh.bundle / dsh.client 清单')
}

pass(LABEL, `${packageRoot} 完整，共 ${(installed.files || []).length} 个清单文件`)
