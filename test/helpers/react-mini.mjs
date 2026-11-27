/**
 * 测试用最小 React 兼容层。
 *
 * 只实现 client.js 用到的五个 API（createElement / useState / useRef /
 * useEffect / useCallback），让浏览器半边的组件可以在 Node 里挂载、重渲染并
 * 断言输出树。刻意不引入真实 React：本包唯一的运行时依赖是宿主提供的 React，
 * 测试也应该保持零依赖。
 */

/** 当前正在渲染的实例：React 用 dispatcher，这里用同样思路的单一指针。 */
let active = null

/**
 * 创建元素（对应 React.createElement）。
 *
 * @param {string | Function} type - 标签名或组件。
 * @param {object | null} [props] - 属性。
 * @param {...unknown} children - 子节点，数组会被摊平，false/null 会被丢弃。
 * @returns {{ type: unknown, props: object }} 元素描述。
 */
export function createElement(type, props, ...children) {
  const merged = { ...(props || {}) }
  if (children.length > 0) {
    const flat = children
      .flat(Infinity)
      .filter((child) => child !== null && child !== undefined && child !== false && child !== true)
    merged.children = flat.length === 1 ? flat[0] : flat
  }
  return { type, props: merged }
}

/**
 * 判断依赖数组是否变化（浅比较）；未提供依赖时每次渲染都算变化。
 *
 * @param {unknown[] | undefined} prev - 上次的依赖。
 * @param {unknown[] | undefined} next - 本次的依赖。
 * @returns {boolean} 是否需要重跑。
 */
function depsChanged(prev, next) {
  if (prev === undefined || next === undefined) return true
  if (prev.length !== next.length) return true
  return next.some((value, index) => !Object.is(value, prev[index]))
}

/** 一个挂载中的组件实例。 */
class Instance {
  constructor(Component, props) {
    this.Component = Component
    this.props = props
    this.slots = []
    this.index = 0
    this.dirty = false
    this.rendering = false
    this.pending = []
    this.tree = null
  }

  /**
   * 取或创建第 index 个 hook 槽位。
   *
   * @param {string} kind - hook 类型，用于发现渲染间顺序变化。
   * @param {() => object} create - 首次渲染时的初始化。
   * @returns {object} 槽位。
   */
  slot(kind, create) {
    const index = this.index++
    let slot = this.slots[index]
    if (slot && slot.kind !== kind) {
      throw new Error(`hook 顺序在两次渲染之间发生了变化（第 ${index} 个）`)
    }
    if (!slot) {
      slot = create()
      slot.kind = kind
      this.slots[index] = slot
    }
    return slot
  }

  /** 渲染一次，并执行本次排队的副作用。 */
  render() {
    this.index = 0
    const jobs = []
    this.pending = jobs
    this.rendering = true
    active = this
    try {
      this.tree = this.Component(this.props)
    } finally {
      active = null
      this.rendering = false
      this.pending = []
    }
    for (const job of jobs) job()
    return this.tree
  }

  /** 只要还有待处理的 setState，就继续渲染（带上限防止死循环）。 */
  flush() {
    let guard = 0
    while (this.dirty) {
      if (++guard > 50) throw new Error('渲染次数超过上限，疑似在渲染期无条件 setState')
      this.dirty = false
      this.render()
    }
    return this.tree
  }

  useState(initial) {
    const slot = this.slot('state', () => ({
      value: typeof initial === 'function' ? initial() : initial,
    }))
    const set = (next) => {
      const value = typeof next === 'function' ? next(slot.value) : next
      if (Object.is(value, slot.value)) return
      slot.value = value
      this.dirty = true
      if (!this.rendering) this.flush()
    }
    return [slot.value, set]
  }

  useRef(initial) {
    return this.slot('ref', () => ({ ref: { current: initial } })).ref
  }

  useEffect(fn, deps) {
    const slot = this.slot('effect', () => ({ deps: undefined, cleanup: null }))
    if (!depsChanged(slot.deps, deps)) return
    slot.deps = deps
    this.pending.push(() => {
      if (typeof slot.cleanup === 'function') slot.cleanup()
      const cleanup = fn()
      slot.cleanup = typeof cleanup === 'function' ? cleanup : null
    })
  }

  useCallback(fn, deps) {
    const slot = this.slot('callback', () => ({ deps, fn }))
    if (depsChanged(slot.deps, deps)) {
      slot.deps = deps
      slot.fn = fn
    }
    return slot.fn
  }

  /** 卸载：执行全部副作用清理。 */
  unmount() {
    for (const slot of this.slots) {
      if (slot && slot.kind === 'effect' && typeof slot.cleanup === 'function') slot.cleanup()
      if (slot) slot.cleanup = null
    }
    this.slots = []
  }
}

/**
 * 挂载一个组件，返回可继续驱动的实例。
 *
 * @param {Function} Component - 组件函数。
 * @param {object} [props] - 传给组件的属性。
 * @returns {Instance} 实例；`tree` 是当前渲染结果。
 */
export function mount(Component, props = {}) {
  const instance = new Instance(Component, props)
  instance.render()
  instance.flush()
  return instance
}

/** 下面四个是组件里实际调用到的 hook，转发到当前渲染实例。 */
export function useState(initial) {
  return requireActive('useState').useState(initial)
}

export function useRef(initial) {
  return requireActive('useRef').useRef(initial)
}

export function useEffect(fn, deps) {
  return requireActive('useEffect').useEffect(fn, deps)
}

export function useCallback(fn, deps) {
  return requireActive('useCallback').useCallback(fn, deps)
}

function requireActive(name) {
  if (!active) throw new Error(`${name} 只能在组件渲染期间调用`)
  return active
}
