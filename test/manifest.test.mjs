/**
 * 清单与打包契约：package.json、cordis.patch.yml、LICENSE。
 *
 * 这些断言防的是「文档承诺了、清单却没兑现」这一类问题——它们不会让插件在
 * 本机报错，但会让用 `dsh plugin add github:...` 安装的人踩空。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './helpers/harness.mjs'

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

/**
 * 读取仓库内的文件。
 *
 * @param {string} relative - 相对仓库根的路径。
 * @returns {string} 文件内容。
 */
function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8')
}

test('清单：基础字段齐全', () => {
  assert.equal(pkg.name, 'dsh-moma-web')
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, 'index.js')
  assert.equal(pkg.license, 'MIT')
  assert.ok(pkg.description.length > 20, 'description 太短，npm search 里看不出来是什么')
  assert.ok(pkg.keywords.includes('dsh-plugin'))
})

test('清单：仓库元信息指向同一个 GitHub 仓库', () => {
  assert.match(pkg.repository.url, /^git\+https:\/\/github\.com\/[\w.-]+\/dsh-moma-web\.git$/)
  const repo = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
  assert.equal(pkg.homepage, `${repo}#readme`)
  assert.equal(pkg.bugs.url, `${repo}/issues`)
  assert.ok(pkg.author && pkg.author.name, '缺少 author，npm 会提示元信息不全')
})

test('清单：exports 与 files 都指向真实存在的文件', () => {
  for (const [key, target] of Object.entries(pkg.exports)) {
    const file = path.join(ROOT, target)
    assert.ok(fs.existsSync(file), `exports["${key}"] -> ${target} 不存在`)
  }
  for (const entry of pkg.files) {
    assert.ok(!entry.includes('*'), `files 里请用字面路径，${entry} 这类通配符无法在这里校验`)
    assert.ok(fs.existsSync(path.join(ROOT, entry)), `files 声明的 ${entry} 不存在`)
  }
})

test('清单：engines 与 scripts', () => {
  assert.match(pkg.engines.dsh, /^>=\d+\.\d+\.\d+ </)
  assert.match(pkg.engines.node, /^>=\d+/)
  // 只要求"跑得到测试"，不锁死引号写法
  assert.match(pkg.scripts.test, /node --test .*test\/\*\.test\.mjs/)
  assert.match(pkg.scripts.check, /node --check/)
})

test('清单：dsh 块声明了 patch 与 web 客户端', () => {
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(fs.existsSync(path.join(ROOT, pkg.dsh.bundle.patch)))
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  // main 插槽由 ui-layout 提供，locale 与 sidebar 各自提供字典和侧栏
  for (const dep of [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-sidebar',
  ]) {
    assert.ok(pkg.dsh.client.inject.includes(dep), `dsh.client.inject 缺少 ${dep}`)
  }
})

test('cordis.patch.yml 插入且只插入一行指向本包', () => {
  const patch = read('cordis.patch.yml')
  assert.match(patch, /^- insert:\s*$/m)
  assert.equal(patch.match(/^\s+name:/gm).length, 1)
  assert.match(patch, /^\s+-\s+id: moma-web$/m)
  assert.match(patch, new RegExp(`^\\s+name: ${pkg.name}$`, 'm'))
  // 行配置到不了浏览器半边，写在这里只会被静默忽略
  assert.ok(!/^\s+config:/m.test(patch), 'cordis.patch.yml 不应再带 config 块')
})

test('包内容只带运行时文件', () => {
  assert.ok(!pkg.files.some((entry) => entry.startsWith('test')), 'test/ 不应进入发布包')
  assert.match(read('LICENSE'), /^MIT License/)
  assert.ok(fs.existsSync(path.join(ROOT, 'README.md')))
  assert.ok(fs.existsSync(path.join(ROOT, 'CHANGELOG.md')))
})

test('README 的安装命令与包名一致', () => {
  const readme = read('README.md')
  assert.match(readme, /dsh plugin --profile web add github:[\w.-]+\/dsh-moma-web/)
  assert.match(readme, /node --test|npm test/)
})
