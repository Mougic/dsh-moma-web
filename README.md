# dsh-moma-web

[![ci](https://github.com/Mougic/dsh-moma-web/actions/workflows/ci.yml/badge.svg)](https://github.com/Mougic/dsh-moma-web/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](#开发)

DeepSeek Harness（DSH）Web 插件：在左侧导航栏新增 **MOMA** 入口，点击后在整个主内容区以无边框 iframe 加载 [moma.ke.com](https://moma.ke.com)。

MOMA 页面以原生方式运行——插件不注入脚本、不改请求、不改样式，也不与 DSH 交换任何数据。它是一个打开的窗口，仅此而已。

<img src="assets/screenshot.png" alt="MOMA 面板在 DSH 中的样子：左侧导航栏的 MOMA 入口，右侧主内容区全屏加载 moma.ke.com" width="880">

## 安装

```bash
# 从 GitHub 安装
dsh plugin --profile web add github:Mougic/dsh-moma-web

# 从本地目录安装（开发调试）
dsh plugin --profile web add /absolute/path/to/dsh-moma-web
```

安装后重启 `dsh web`，左侧导航栏会出现 MOMA 图标。

确认已生效：

```bash
dsh --profile web --dump-config | grep dsh-moma-web
```

### GitHub 安装不需要构建授权

本包发布的是**构建产物**（纯 JavaScript，无编译步骤），所以 `dsh plugin --profile web add github:Mougic/dsh-moma-web` 不需要为 `prepare` 脚本放开 pnpm 的构建权限。

如果你改成发布 TypeScript 源码，就得同时提供 `prepare` 脚本，并让用户在 profile 的 `pnpm-workspace.yaml` 里授权：

```yaml
allowBuilds:
  dsh-moma-web: true
```

### 兼容的 DSH 版本

`package.json` 里声明了 `"engines": { "dsh": ">=0.2.0 <0.3.0" }`。安装和 profile 启动会拿运行中的 DSH 版本校验这个范围，不满足就拒绝加载。范围按 semver 判定并**包含预发布版本**，所以 `0.2.2-rc.5` 这类预览版同样在支持范围内。

## 配置

### 宿主侧：没有配置项

`cordis.patch.yml` 只插入一行，不带 `config`。这不是省略：DSH 激活浏览器 bundle 时只传插件名（`{ name }`），插件行里的 `config` **不会**传到浏览器那一半，写在这里的开关不可能生效。要关掉入口，直接从 profile 移除插件行：

```bash
dsh plugin --profile web remove dsh-moma-web
```

### 浏览器侧：`client.js` 顶部常量

| 常量 | 默认值 | 说明 |
|---|---|---|
| `DEFAULT_URL` | `https://moma.ke.com` | 面板加载的地址 |
| `DEFAULT_WATCHDOG_MS` | `12000` | 超过这个时间仍在加载，给出不阻塞的「仍在加载」提示 |
| `DEFAULT_BLOCKED_MS` | `30000` | 超过这个时间仍未加载成功，判定失败并给出提示卡 |
| `IFRAME_ALLOW` | `clipboard-read; clipboard-write; fullscreen` | 下放给 iframe 的权限 |

不想改代码时，可以在 DSH 启动前用全局变量覆盖（由自定义 profile 脚本或浏览器插件注入）：

```js
window.DSH_MOMA_WEB_URL = 'https://moma.ke.com'
window.DSH_MOMA_WEB_WATCHDOG_MS = 20000
window.DSH_MOMA_WEB_BLOCKED_MS = 45000
```

覆盖值非法（空串、非字符串、非正数）时回落到默认值，不会把面板卡在某个中间态。

覆盖必须在 **DSH 启动前**设好：bundle 一旦激活就已经读过这几个值，事后在浏览器控制台里改不会再生效（要重新加载页面）。

## 加载与失败判定

| 阶段 | 触发条件 | 界面 |
|---|---|---|
| 加载中 | 面板打开 | 居中的加载提示 |
| 仍在加载 | 超过 `DEFAULT_WATCHDOG_MS` | 顶部提示条 +「在新标签页打开」；iframe 继续加载，**不判定失败** |
| 失败 | 超过 `DEFAULT_BLOCKED_MS`，或 iframe 触发 `error` | 提示卡：在新标签页打开 / 重试 / 复制地址 / 仍然继续，并保留可复制的地址 |

判定是"没有在时限内成功加载"，本质上是猜测——站点可能已经渲染出内容，只是某个子资源还在等。所以提示卡必须有出口：「仍然继续」把提示收起、把 iframe 交还给用户；重试会重新计时并把收起状态一并清掉。

## 关于 iframe 拦截

部分站点会返回 `X-Frame-Options: DENY` 或 `Content-Security-Policy: frame-ancestors`，浏览器据此拒绝在 iframe 中显示。

插件无法绕过这类限制——绕过它等于替站点做出它明确拒绝的事。发生这种情况时，面板会显示提示卡，提供**在新标签页打开 MOMA** 与**复制地址**。MOMA 在新标签页中与独立访问完全一致。

判断方式是等：跨域的拒绝页面在多数浏览器里仍会触发 `load`，所以「没有在时限内成功加载」比 `onerror` 更可靠。网络慢也会超时，因此判定失败之前先给一次不阻塞的提示，失败后仍然有**重试**。

## iframe 权限

| 权限 | 用途 |
|---|---|
| `clipboard-read` / `clipboard-write` | 面板内编辑器的复制粘贴 |
| `fullscreen` | 看板全屏 |

麦克风、摄像头、屏幕采集**没有**下放。若 MOMA 之后确实需要，在 `client.js` 的 `IFRAME_ALLOW` 里加一项即可——这是有意的手动步骤，不是遗漏。

**为什么没有 `sandbox`。** 加了 `sandbox` 之后，MOMA 的登录态、Cookie、脚本能力都要逐项重新放开，少开一项就是一个难查的"某个按钮不响应"。这个插件的定位是"打开一扇窗"，不是"隔离一个第三方页面"，所以不额外加限制——真需要隔离时，正确的做法是新开标签页，而不是在 iframe 上打补丁。

## 项目结构

```
dsh-moma-web/
├── package.json            # dsh.bundle / dsh.client 清单 + engines
├── cordis.patch.yml        # 往 Loader 插入一行
├── index.js                # 宿主半边（不注册工具，不转发数据）
├── schema.js               # 宿主配置的 Standard Schema 实现
├── client.js               # 浏览器半边：侧栏入口 + 主面板
├── assets/
│   ├── icon.png            # 侧栏图标（导出用，运行时不读，见下）
│   └── screenshot.png      # README 配图（不进发布包）
├── test/
│   ├── helpers/            # 最小 React 运行时、加载夹具、semver
│   ├── *.test.mjs          # npm test 跑的用例
│   └── *-check.mjs         # 可选对照脚本（默认跳过）
├── .github/workflows/ci.yml
├── CHANGELOG.md
└── README.md
```

## 实现要点

**两个插槽。** 侧栏入口注册到 `sidebar.panellist`（`list` 类型，第 2 个参数是图标组件，宿主传给它 `{ size, active }`）；面板本体注册到 `main`（`keyed` 类型）。两者用同一个 id `moma`——这是点击后能打开面板的唯一原因。

**高度靠 flex，不靠 `calc`。** 根节点撑满内容区，iframe 用 `flex: 1` 吃掉剩余高度。DSH 的顶部 header 高度因形态而异，用 `calc(100vh - header)` 就需要猜一个固定值，猜错就是滚动条或留白。

**图标内联为 data URL。** 侧栏在插件包资源如何被宿主暴露这件事上并没有稳定约定，内联可以让图标不依赖路径解析。`assets/icon.png` 与内联副本必须同步，`test/icon.test.mjs` 会逐字节比对——只换图不改内联会直接挂测试。

**React 走平台模块。** `client.js` 是 closure-factory 格式，通过 `require('react')` 取平台提供的 React；内联一份会让 Hooks 因实例分裂而失效。测试里用的是自带的 40 行 hook 运行时，所以 `npm test` 仍然是零依赖。

**`Config` 必须是 schema。** DSH 用 Standard Schema 接口校验插件行配置（`Config['~standard'].validate(config)`），导出一个普通对象会在加载时直接抛 `Cannot read properties of undefined (reading 'validate')`，整行插件起不来。`schema.js` 是一个零依赖的等价实现，因此不必往 profile 里加 `@deepseek-ai/schemastery`。

**服务依赖只声明用到的。** `client.js` 的 `inject` 只列 `slots` 与 `locale`；`layout` 没有任何调用，声明它只是给自己加一条无谓的启动前置条件。`package.json` 的 `dsh.client.inject` 是另一回事——`main` 插槽由 `@deepseek-ai/dsh-client-ui-layout` 提供，所以那里仍然保留它。

**注册元信息只写宿主认识的字段，组件身份必须稳定。** `slots.register` 的 meta 只放 `name` / `key`（面板）或 `name` / `id` / `order` / `label`（侧栏行）。多带一个宿主不认识的字段（例如 `locale`），宿主可能就一直等它，面板停在加载态；而把组件写成 `inject` 回调里的内联函数，则会让每次重挂都产生新身份，iframe 跟着反复重载——外部表现是"一直加载 + 侧栏图标闪烁"。`test/client-registration.test.mjs` 同时断言这两点：meta 的键集合，以及重复 `inject` 时组件引用不变。

## 开发

需要 Node ≥ 22（`node --test` 的 glob 与 `node:test` 的 mock timers 都要求较新的版本；CI 跑 22 与 24）。

本包没有运行时依赖，也没有开发依赖，因此**不需要 `npm install`**：

```bash
npm test              # 行为与契约用例，约 1.5 秒
npm run test:pack     # 发布包清单（拉起一次 npm，约 9 秒）
npm run test:browser  # 真实浏览器里的布局断言（见下）
npm run check         # 三个 JS 文件的语法检查
npm run verify        # check + test + test:pack
```

分成三个入口是为了让日常回路保持在一秒级：`npm test` 只跑纯 Node 用例，`npm pack` 那种要拉起子进程的放到 `test:pack`，需要浏览器的放到 `test:browser`。CI 三者都跑。

### 浏览器级检查（N8）

`npm run test:browser` 把面板的三种状态（加载中 / 失败提示 / 收起提示）序列化成真实 HTML，交给**本机已有的** Edge / Chrome / Chromium 渲染，然后量尺寸：根节点是否撑满、iframe 有没有塌成 0 高、加载层是否 `pointer-events: none`、失败提示卡在 1280 与 375 宽度下是否都放得下。

它**不引入任何依赖**：直接通过 CDP 驱动浏览器（Node 自带的 `child_process` + `WebSocket`），不装 Playwright / Puppeteer，也不会下载浏览器。找不到 Chromium 系浏览器时打印 `SKIP` 并退出 0，所以它同样不是默认流程的硬前置条件；需要指定路径时用 `DSH_BROWSER=/path/to/chrome`。

与 `npm test` 的分工是清晰的：Node 侧断言**行为**（状态机、按钮、计时、重挂载），浏览器侧断言**布局**（flex 是否真撑开、覆盖层是否真居中）。`npm test` 取代不了它，它也取代不了 `npm test`。

测试覆盖（`npm test`）：清单与注册项、`Config` 的 Standard Schema 合规性、URL 与两个时限的覆盖及回落、图标尺寸与内联一致性、iframe 权限与属性、加载三阶段、失败提示的四项操作、重试重新挂载、成功加载后不误报、面板组件身份稳定。

### 可选：对照真实运行的脚本

三个脚本默认打印 `SKIP` 并以退出码 0 结束，只有设置了对应环境变量时才会真正校验——默认流程不依赖本地是否装过 DSH：

```bash
CORDIS_PATH=<@deepseek-ai/cordis 目录> node test/install-sim.mjs
APP_BOOT=<@deepseek-ai/dsh-app-boot 目录> node test/engines-check.mjs
PACKAGE_ROOT=<已安装该包的目录> node test/packaging-check.mjs
```

| 脚本 | 前置条件 | 校验什么 |
|---|---|---|
| `install-sim.mjs` | 本地有一份 `@deepseek-ai/cordis` | 宿主半边的模块形状与 `Config` 契约能被 Cordis 接受 |
| `engines-check.mjs` | 本地有一份 `@deepseek-ai/dsh-app-boot` | 这份 DSH 的版本落在 `engines.dsh` 之内 |
| `packaging-check.mjs` | 已把本包装进某个 profile | 安装副本没有缺文件 |

**怎么拿到这三个路径。** 它们都在 DSH 的安装目录或 profile 里，不在本仓库：

- `@deepseek-ai/cordis`、`@deepseek-ai/dsh-app-boot`：随 DSH 一起分发，通常在 DSH 安装目录的 `resources/runtime` 或 profile 的 `node_modules/@deepseek-ai/` 下。用 `dsh --version` 找到应用根目录，再在 `node_modules/@deepseek-ai/` 里找同名目录即可。
- `PACKAGE_ROOT`：装完插件后是 `<DSH 用户目录>/profiles/<profile>/node_modules/dsh-moma-web`（Windows 上 `<DSH 用户目录>` 一般就是 `%USERPROFILE%\.dsh`）。

这三项**不在 CI 里跑**，也不会被 `npm test` 拉起来——本机没有这些包时它们只会打印 `SKIP`。它们回答的是"我这台机器上的 DSH 到底吃不吃这个包"，属于换环境时的手工确认，不是每次提交都要过的门。

## DSH 升版时怎么跟

`engines.dsh` 是硬闸门：DSH 一旦发布 `0.3.0`，本插件会被直接拒绝加载（不是降级运行）。升版时按这个顺序走：

1. **看 DSH 的更新说明**，重点确认三件事：客户端 `slots` 注册契约（`main` / `sidebar.panellist` 的 meta 字段）、`locale` 服务的 `register` / `bind` 签名、`dsh.client` 清单字段（`platform` / `immediately` / `inject`）。
2. **改 `package.json` 的 `engines.dsh`** 到新范围，并在 `test/engines.test.mjs` 里同步调整接受/拒绝的样例版本——那里固定的就是"README 承诺支持哪些版本"。
3. **跑全套**：`npm run verify`、`npm run test:browser`；本机装了对应 DSH 的话，再跑 `APP_BOOT=... node test/engines-check.mjs` 与 `PACKAGE_ROOT=... node test/packaging-check.mjs`。
4. **在真实 DSH 里打开一次面板**，确认侧栏行、面板、语言切换、失败提示都还正常——自动化测不到宿主侧的插槽渲染。
5. **提交前写进 `CHANGELOG.md`**：兼容性变更单独一节，注明"只改 engines"还是"适配了新的插槽契约"。
6. **版本号按语义化版本走**：仅放宽/收紧 `engines` → patch；适配了 API 但用户无感 → minor；需要用户改配置或行为变化 → major。

## 许可

MIT
