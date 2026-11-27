/**
 * 可选对照脚本共用的输出约定。
 *
 * 约定是：前置条件不满足 -> SKIP 且退出码 0（默认流程不受影响）；前置条件满足
 * 但校验不通过 -> FAIL 且退出码 1（此时它就是个真正的回归检查）。
 */

import fs from 'node:fs'

/**
 * 打印跳过原因并正常退出。
 *
 * @param {string} label - 脚本名。
 * @param {string} reason - 为什么跳过。
 */
export function skip(label, reason) {
  console.log(`SKIP ${label}: ${reason}`)
  process.exit(0)
}

/**
 * 打印成功。
 *
 * @param {string} label - 脚本名。
 * @param {string} [detail] - 补充信息。
 */
export function pass(label, detail) {
  console.log(`PASS ${label}${detail ? `: ${detail}` : ''}`)
}

/**
 * 打印失败并以非零码退出。
 *
 * @param {string} label - 脚本名。
 * @param {string} reason - 失败原因。
 */
export function fail(label, reason) {
  console.error(`FAIL ${label}: ${reason}`)
  process.exit(1)
}

/**
 * 读取必需的环境变量，缺失则跳过。
 *
 * @param {string} name - 环境变量名。
 * @param {string} label - 脚本名。
 * @param {string} hint - 前置条件说明。
 * @returns {string} 变量值。
 */
export function requireEnv(name, label, hint) {
  const value = process.env[name]
  if (!value) skip(label, `未设置 ${name}（前置条件：${hint}）`)
  return value
}

/**
 * 读取并解析 JSON，失败时给出一行 FAIL 而不是抛栈。
 *
 * @param {string} file - 文件路径。
 * @param {string} label - 脚本名。
 * @returns {object} 解析结果。
 */
export function readJson(file, label) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    fail(label, `读不到 ${file}：${error.message}`)
  }
  try {
    // 有些 Windows 工具写出的 JSON 带 BOM
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch (error) {
    fail(label, `${file} 不是合法 JSON：${error.message}`)
  }
  return {}
}
