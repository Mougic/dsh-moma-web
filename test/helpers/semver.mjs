/**
 * 精简 semver：只覆盖 publication 清单里用到的区间语法（比较符 + 空格取与）。
 *
 * 语义对齐 `semver.satisfies(version, range, { includePrerelease: true })` ——
 * README 承诺 DSH 的引擎校验「包含预发布版本」，所以 0.2.2-rc.5 落在
 * `>=0.2.0 <0.3.0` 之内。这里不追求完整 semver 实现，只固定我们自己声明的
 * 区间在预期版本上的结果。
 */

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/**
 * 解析版本号。
 *
 * @param {string | object} input - 版本字符串或已解析结果。
 * @returns {{ major: number, minor: number, patch: number, prerelease: string[] }}
 */
export function parseVersion(input) {
  if (typeof input === 'object' && input !== null) return input
  const match = VERSION_RE.exec(String(input).trim())
  if (!match) throw new Error(`不是合法版本号：${input}`)
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

/**
 * 比较两个标识符：数字按大小，数字标识符小于字母标识符。
 *
 * @param {string} a - 左侧。
 * @param {string} b - 右侧。
 * @returns {number} -1 / 0 / 1
 */
function compareIdentifiers(a, b) {
  const aIsNumber = /^\d+$/.test(a)
  const bIsNumber = /^\d+$/.test(b)
  if (aIsNumber && bIsNumber) {
    if (Number(a) === Number(b)) return 0
    return Number(a) < Number(b) ? -1 : 1
  }
  if (aIsNumber) return -1
  if (bIsNumber) return 1
  if (a === b) return 0
  return a < b ? -1 : 1
}

/**
 * 按 semver 顺序比较版本（正式版高于同号预发布版）。
 *
 * @param {string | object} left - 左侧版本。
 * @param {string | object} right - 右侧版本。
 * @returns {number} -1 / 0 / 1
 */
export function compare(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)

  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }

  if (!a.prerelease.length && !b.prerelease.length) return 0
  if (!a.prerelease.length) return 1
  if (!b.prerelease.length) return -1

  const length = Math.max(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < length; index += 1) {
    if (a.prerelease[index] === undefined) return -1
    if (b.prerelease[index] === undefined) return 1
    const result = compareIdentifiers(a.prerelease[index], b.prerelease[index])
    if (result !== 0) return result
  }
  return 0
}

/**
 * 判断版本是否满足区间。
 *
 * @param {string} version - 待判断版本。
 * @param {string} range - 区间，例如 `>=0.2.0 <0.3.0`。
 * @returns {boolean} 是否满足。
 */
export function satisfies(version, range) {
  const parsed = parseVersion(version)
  return String(range)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => {
      const match = /^(>=|<=|>|<|=)?\s*(.+)$/.exec(token)
      const operator = match[1] || '='
      const result = compare(parsed, parseVersion(match[2]))
      switch (operator) {
        case '>=':
          return result >= 0
        case '<=':
          return result <= 0
        case '>':
          return result > 0
        case '<':
          return result < 0
        default:
          return result === 0
      }
    })
}
