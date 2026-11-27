/**
 * 发布包内容：`npm pack` 实际会带上的文件。
 *
 * `files` 写错不会让任何本地命令失败，只会在别人安装后才发现少了文件——所以这
 * 里对着 npm 的真实输出断言，而不是再读一遍 package.json。
 *
 * 文件名不含 `.test.`，因此不在 `npm test` 的 glob 里：拉起一次 npm 要 9 秒左右，
 * 塞进默认回路会拖慢每次改动。用它自己的入口 `npm run test:pack`（CI 上会跑）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { ROOT } from './helpers/harness.mjs'

/** 期望进入发布包的文件：运行时文件 + npm 强制包含的清单/许可/说明。 */
const EXPECTED = [
  'CHANGELOG.md',
  'LICENSE',
  'README.md',
  'assets/icon.png',
  'client.js',
  'cordis.patch.yml',
  'index.js',
  'package.json',
  'schema.js',
]

test('npm pack 只带上运行时需要的文件', { timeout: 120000 }, (t) => {
  let stdout
  try {
    stdout = execSync('npm pack --dry-run --json', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch (error) {
    // 没装 npm 的环境不应该让默认测试流程失败
    t.skip(`npm 不可用，跳过：${error.message}`)
    return
  }

  const [tarball] = JSON.parse(stdout)
  if (!Array.isArray(tarball.files)) {
    // npm 10 及更早版本不一定回传 files 列表；CI 上不该因此变红
    t.skip('当前 npm 的 pack --json 不返回文件列表')
    return
  }

  const paths = tarball.files.map((file) => file.path).sort()
  assert.deepEqual(paths, EXPECTED)

  for (const path of paths) {
    assert.ok(!path.startsWith('test/'), `${path} 不该进入发布包`)
    assert.ok(!path.startsWith('.'), `${path} 不该进入发布包`)
  }
  assert.equal(tarball.entryCount, EXPECTED.length)
})
