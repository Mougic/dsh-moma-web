/**
 * 零依赖的浏览器驱动：直接说 CDP（Chrome DevTools Protocol）。
 *
 * 为什么不用 Playwright / Puppeteer：本包的定位是"装上就走、不需要装任何东西"，
 * 给一个 README 配图级别的布局检查引入上百 MB 的开发依赖并不划算。这里只用
 * Node 自带的 `child_process` 与 `WebSocket`（Node ≥ 22），驱动机器上已经存在的
 * Chromium 系浏览器：Edge、Chrome、Chromium 任一即可。
 *
 * 找不到浏览器时返回 `{ skipped }`，调用方跳过即可——它永远不该成为默认流程的
 * 硬前置条件。
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 各平台常见的 Chromium 系浏览器位置。 */
const CANDIDATES = {
  win32: [
    '%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe',
    '%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe',
    '%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe',
    '%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe',
    '%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ],
}

/**
 * 找出一个可用的浏览器可执行文件。
 *
 * @returns {string | null} 绝对路径，或 null。
 */
export function findBrowser() {
  const override = process.env.DSH_BROWSER
  if (override) return fs.existsSync(override) ? override : null

  for (const template of CANDIDATES[process.platform] || []) {
    const expanded = template.replace(/%([^%]+)%/g, (_, name) => process.env[name] || '')
    if (expanded && fs.existsSync(expanded)) return expanded
  }
  return null
}

/** 一条 CDP 连接。 */
class Connection {
  constructor(socket) {
    this.socket = socket
    this.nextId = 0
    this.pending = new Map()
    this.waiters = new Map()
    socket.addEventListener('message', (event) => this.dispatch(event.data))
  }

  /**
   * 分发一条 CDP 消息：带 id 的是应答，其余是事件。
   *
   * @param {string} raw - 原始 JSON。
   */
  dispatch(raw) {
    const message = JSON.parse(raw)
    if (typeof message.id === 'number') {
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      if (message.error) entry.reject(new Error(`${message.error.message} (${message.error.code})`))
      else entry.resolve(message.result)
      return
    }
    const listeners = this.waiters.get(message.method)
    if (!listeners) return
    this.waiters.delete(message.method)
    for (const resolve of listeners) resolve(message.params)
  }

  /**
   * 发一条 CDP 命令。
   *
   * @param {string} method - 命令名。
   * @param {object} [params] - 参数。
   * @param {string} [sessionId] - 扁平化会话 id。
   * @returns {Promise<object>} 命令结果。
   */
  send(method, params = {}, sessionId) {
    const id = ++this.nextId
    const payload = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.socket.send(JSON.stringify(payload))
    })
  }

  /**
   * 等一个事件（只等一次）。
   *
   * @param {string} method - 事件名。
   * @returns {Promise<object>} 事件参数。
   */
  once(method) {
    return new Promise((resolve) => {
      const listeners = this.waiters.get(method) || []
      listeners.push(resolve)
      this.waiters.set(method, listeners)
    })
  }

  close() {
    try {
      this.socket.close()
    } catch {
      // 关闭失败无所谓，进程马上就被杀掉
    }
  }
}

/**
 * 建立一条到浏览器的 WebSocket 连接。
 *
 * @param {string} url - `ws://` 调试地址。
 * @returns {Promise<Connection>} 连接。
 */
function connect(url) {
  const socket = new WebSocket(url)
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', () => resolve(new Connection(socket)), { once: true })
    socket.addEventListener('error', () => reject(new Error('无法连接浏览器调试端口')), { once: true })
  })
}

/**
 * 启动浏览器，等它把调试地址打到 stderr。
 *
 * @param {string} executable - 浏览器路径。
 * @param {string} userDataDir - 临时用户目录，保证与用户日常浏览器隔离。
 * @returns {{ child: import('node:child_process').ChildProcess, endpoint: Promise<string> }}
 */
function launch(executable, userDataDir) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ]
  // CI 容器常以 root 运行，Chromium 在这种环境下必须关掉沙箱
  if (process.env.CI) args.unshift('--no-sandbox')

  const child = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'] })

  const endpoint = new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('浏览器 15 秒内没有输出调试地址')), 15000)
    child.stderr.on('data', (chunk) => {
      buffer += chunk.toString()
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer)
      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`浏览器提前退出（code ${code}）`))
    })
  })

  return { child, endpoint }
}

/**
 * 起一个浏览器，交给任务函数用一个页面做检查，结束后清干净。
 *
 * @param {(page: { goto: Function, viewport: Function, evaluate: Function }) => Promise<void>} task
 * @returns {Promise<{ skipped: string | null }>} 跳过原因，未跳过时为 null。
 */
export async function withPage(task) {
  const executable = findBrowser()
  if (!executable) {
    return { skipped: '未找到 Chromium 系浏览器（Edge / Chrome / Chromium），可用 DSH_BROWSER 指定路径' }
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-moma-browser-'))
  const { child, endpoint } = launch(executable, userDataDir)
  let connection = null

  try {
    connection = await connect(await endpoint)
    const { targetId } = await connection.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await connection.send('Target.attachToTarget', { targetId, flatten: true })
    await connection.send('Page.enable', {}, sessionId)

    const page = {
      /**
       * 打开一个本地页面并等 load 事件。
       *
       * @param {string} url - 目标地址。
       */
      async goto(url) {
        const loaded = connection.once('Page.loadEventFired')
        await connection.send('Page.navigate', { url }, sessionId)
        await loaded
      },
      /**
       * 设定视口尺寸。
       *
       * @param {number} width - 宽度。
       * @param {number} height - 高度。
       */
      async viewport(width, height) {
        await connection.send(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: false },
          sessionId
        )
      },
      /**
       * 在页面里求值并取回结果。
       *
       * @param {string} expression - 要执行的表达式。
       * @returns {Promise<unknown>} 结果。
       */
      async evaluate(expression) {
        const { result, exceptionDetails } = await connection.send(
          'Runtime.evaluate',
          { expression, returnByValue: true, awaitPromise: true },
          sessionId
        )
        if (exceptionDetails) {
          throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
        }
        return result.value
      },
    }

    await task(page)
    return { skipped: null }
  } finally {
    if (connection) connection.close()
    try {
      child.kill()
    } catch {
      // 已退出
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true })
    } catch {
      // Windows 上子进程可能还占着目录；临时目录残留不影响结论
    }
  }
}
