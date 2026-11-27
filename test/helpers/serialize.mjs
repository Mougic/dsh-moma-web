/**
 * 把渲染树序列化成真实 HTML，供浏览器级检查使用。
 *
 * 只处理 client.js 实际产出的那点属性子集：内联 style、aria-/data-、class、id、
 * 表单属性的布尔值，以及 `<style>` 里的原始 CSS 文本。不追求通用——通用序列化器
 * 是另一个依赖，而这里的目标是"零依赖地把面板搬到真实浏览器里量一次尺寸"。
 */

/**
 * 驼峰转 kebab-case，用于 CSS 属性名。
 *
 * @param {string} key - 例如 `minHeight`。
 * @returns {string} 例如 `min-height`。
 */
function cssName(key) {
  return key.replace(/([A-Z])/g, '-$1').toLowerCase()
}

/** React 属性名与 HTML 属性名不一致的那几个。 */
const ATTR_ALIASES = {
  className: 'class',
  allowFullScreen: 'allowfullscreen',
  referrerPolicy: 'referrerpolicy',
  tabIndex: 'tabindex',
}

/**
 * 转义文本节点。
 *
 * @param {string} value - 原始文本。
 * @returns {string} 安全文本。
 */
function escapeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * 转义属性值。
 *
 * @param {string} value - 原始值。
 * @returns {string} 安全值。
 */
function escapeAttr(value) {
  return escapeText(value).replace(/"/g, '&quot;')
}

/**
 * 把内联样式对象转成 CSS 声明串。
 *
 * @param {object} style - React 风格的内联样式。
 * @returns {string} 例如 `height:100%;flex:1 1 auto`。
 */
export function styleToCss(style) {
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => `${cssName(key)}:${value}`)
    .join(';')
}

/**
 * 序列化一个元素（或子树）。
 *
 * @param {unknown} node - 渲染树节点。
 * @returns {string} HTML。
 */
export function toHtml(node) {
  if (node === null || node === undefined || node === false) return ''
  if (Array.isArray(node)) return node.map(toHtml).join('')
  if (typeof node === 'string' || typeof node === 'number') return escapeText(node)

  const { type, props = {} } = node
  const attributes = []

  if (props.style && typeof props.style === 'object') {
    attributes.push(`style="${escapeAttr(styleToCss(props.style))}"`)
  }

  for (const [key, value] of Object.entries(props)) {
    if (key === 'style' || key === 'children' || key === 'ref' || key === 'key') continue
    if (key.startsWith('on')) continue
    if (value === undefined || value === null || value === false) continue
    const name = ATTR_ALIASES[key] || key
    if (value === true) {
      attributes.push(name)
      continue
    }
    attributes.push(`${name}="${escapeAttr(value)}"`)
  }

  const open = `<${type}${attributes.length ? ' ' + attributes.join(' ') : ''}>`

  // <style> 的内容是 CSS，不能按文本转义
  if (type === 'style') return `${open}${props.children ?? ''}</style>`

  return `${open}${toHtml(props.children)}</${type}>`
}

/**
 * 把面板渲染树包成一个可独立打开的页面。
 *
 * `#host` 撑满视口并作为 flex 容器，这样面板根节点的 `height: 100%` 才有参照物——
 * 与它在 DSH 内容区里的处境一致。
 *
 * @param {unknown} tree - 面板渲染树。
 * @param {{ iframeSrc?: string }} [options] - 可把 iframe 指向 about:blank，避免测试联网。
 * @returns {string} 完整 HTML 文档。
 */
export function toDocument(tree, options = {}) {
  const rewritten = rewriteType(tree, 'iframe', (element) =>
    options.iframeSrc ? { ...element, props: { ...element.props, src: options.iframeSrc } } : element
  )
  return [
    '<!doctype html>',
    '<html lang="zh">',
    '<head><meta charset="utf-8"><title>dsh-moma-web fixture</title>',
    '<style>html,body{margin:0;height:100%}</style></head>',
    `<body><div id="host" style="height:100%;display:flex">${toHtml(rewritten)}</div></body>`,
    '</html>',
  ].join('')
}

/**
 * 对指定标签名的元素做一次改写。
 *
 * @param {unknown} node - 渲染树节点。
 * @param {string} type - 标签名。
 * @param {(element: object) => object} transform - 改写函数。
 * @returns {unknown} 改写后的树。
 */
function rewriteType(node, type, transform) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map((child) => rewriteType(child, type, transform))
  const element = node.type === type ? transform(node) : node
  if (!element.props || element.props.children === undefined) return element
  return {
    ...element,
    props: { ...element.props, children: rewriteType(element.props.children, type, transform) },
  }
}
