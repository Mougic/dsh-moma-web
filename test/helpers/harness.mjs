/**
 * 浏览器半边的测试夹具。
 *
 * client.js 是 closure-factory 格式：它在模块求值时调用
 * `window.__ModuleLoader__.load({ id, factory })`，由宿主把 `require` 传进
 * factory。这里模拟这个最小契约，让测试能拿到插件真正导出的对象。
 */

import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as reactMini from './react-mini.mjs'

/** 仓库根目录。 */
export const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')

/** 客户端 bundle 的绝对路径。 */
export const CLIENT_PATH = path.join(ROOT, 'client.js')

/** 每次 import 都换一个 query，避免 ESM 缓存让用例之间互相污染。 */
let loadCount = 0

/**
 * 造一个假的 window。
 *
 * @param {object} [overrides] - 额外属性，例如 `DSH_MOMA_WEB_URL` 或 `top`。
 * @returns {object} window 替身，`opened` 记录 window.open 的调用。
 */
export function createWindow(overrides = {}) {
  const opened = []
  return {
    opened,
    open(url, target, features) {
      opened.push({ url, target, features })
      return {}
    },
    ...overrides,
  }
}

/**
 * 加载客户端 bundle 并执行 factory。
 *
 * @param {{ window?: object }} [options] - 可注入自定义 window。
 * @returns {Promise<{ definition: object, exports: object, window: object }>}
 */
export async function loadBundle(options = {}) {
  const win = options.window || createWindow()
  const definitions = []
  win.__ModuleLoader__ = {
    load(definition) {
      definitions.push(definition)
    },
  }
  globalThis.window = win

  await import(pathToFileURL(CLIENT_PATH).href + '?run=' + ++loadCount)

  if (definitions.length !== 1) {
    throw new Error(`期望 __ModuleLoader__.load 被调用 1 次，实际 ${definitions.length} 次`)
  }
  const definition = definitions[0]
  const exports = definition.factory(fakeRequire)
  return { definition, exports, window: win }
}

/**
 * factory 唯一允许依赖的模块是平台提供的 react。
 *
 * @param {string} id - 模块名。
 * @returns {object} 模块导出。
 */
function fakeRequire(id) {
  if (id === 'react') return reactMini
  throw new Error(`未预期的 require('${id}')：浏览器半边只应使用平台提供的模块`)
}

/**
 * 造一个浏览器上下文，记录插件的注册行为。
 *
 * @param {{ language?: 'zh' | 'en' }} [options] - 语言决定 `t()` 的取值。
 * @returns {{ ctx: object, calls: object }} 上下文与调用记录。
 */
export function createContext(options = {}) {
  const language = options.language || 'zh'
  const calls = { injected: [], registered: [], dictionaries: [], bound: [], factories: [] }
  let dictionary = { zh: {}, en: {} }

  const ctx = {
    effect(run) {
      return run()
    },
    slots: {
      inject(name, factory) {
        calls.injected.push(name)
        calls.factories.push({ name, factory })
        factory()
        return () => {}
      },
      register(meta, component) {
        calls.registered.push({ meta, component })
        return meta
      },
    },
    locale: {
      register(ns, dict) {
        calls.dictionaries.push({ ns, dict })
        dictionary = dict
        return () => {}
      },
      bind(ns) {
        calls.bound.push(ns)
        return (key) => dictionary[language][key] ?? key
      },
    },
  }

  return { ctx, calls }
}

/**
 * 把渲染树摊平成元素数组（字符串等非元素节点会被跳过）。
 *
 * @param {unknown} node - 渲染树或子树。
 * @param {object[]} [out] - 收集数组。
 * @returns {object[]} 元素列表。
 */
export function collect(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out)
    return out
  }
  out.push(node)
  if (node.props) collect(node.props.children, out)
  return out
}

/**
 * 按标签名或断言筛选元素。
 *
 * @param {unknown} tree - 渲染树。
 * @param {string | ((element: object) => boolean)} matcher - 标签名或断言。
 * @returns {object[]} 匹配的元素。
 */
export function byType(tree, matcher) {
  const test = typeof matcher === 'function' ? matcher : (element) => element.type === matcher
  return collect(tree).filter(test)
}

/**
 * 取节点的可见文本（递归拼接字符串子节点）。
 *
 * @param {unknown} node - 渲染树或子树。
 * @returns {string} 文本。
 */
export function text(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join('')
  return text(node.props ? node.props.children : undefined)
}

/**
 * 按 role 找元素，测试里用来定位提示层。
 *
 * @param {unknown} tree - 渲染树。
 * @param {string} role - 目标 role。
 * @returns {object | undefined} 第一个匹配元素。
 */
export function byRole(tree, role) {
  return byType(tree, (element) => element.props && element.props.role === role)[0]
}
