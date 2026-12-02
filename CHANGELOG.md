# Changelog

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [2.0.0] - 2026-12-02

面板改为在独立窗口中打开 MOMA，不再内嵌 iframe。**行为变化**，故走主版本号。

### 修复

- **登录死循环的根因是站点 Cookie 策略，不是状态机。** moma.ke.com 下发的 `lianjia_ssid` 是 `domain=.ke.com`、**没有 `SameSite` 属性**，浏览器按默认 `Lax` 处理。DSH 的渲染进程是另一个站点（回环地址），嵌在其中的 iframe 对 `ke.com` 是跨站，浏览器不会在跨站 iframe 的导航和子资源请求里发送 `Lax` Cookie。于是 iframe 永远拿不到登录态：moma 判定未登录 → 跳 login.ke.com → 回调写入 Cookie → 下一次导航依旧不发送 → 再跳回 login，形成 ping-pong。外部表现就是 MOMA logo 反复闪现，永远进不去。
- **这个限制在插件侧无法绕过。** Cookie 的发送规则由浏览器内核强制，前端 JS 拿不到任何可用的绕过手段（改 src、加 sandbox、降级 iframe 属性都无效）。只有顶层页面会携带 `Lax` Cookie。
- **改为独立窗口承载。** 侧栏 MOMA 打开的面板改为一张说明卡，主按钮用固定窗口名 `dsh-moma-window` 打开 `window.open`，重复点击复用同一个窗口；顶层窗口下 Cookie 为第一方，登录与使用都正常。

### 变更

- 移除 iframe 及配套的加载态机（`loading` / `slow` / `redirecting` / `blocked`）、`watchdogMs` / `blockedMs` 时限、`DEFAULT_WATCHDOG_MS` / `DEFAULT_BLOCKED_MS` / `STABILIZE_MS` / `REDIRECTING_BLOCKED_BONUS_MS` 常量，以及 `DSH_MOMA_WEB_WATCHDOG_MS` / `DSH_MOMA_WEB_BLOCKED_MS` 运行时覆盖。
- 保留 `window.DSH_MOMA_WEB_URL` 覆盖与剪贴板复制。
- 文案字典改为 `cardTitle` / `cardBody` / `openWindow` / `copyAddress` / `copied` / `openHint`。

## [1.1.0] - 2026-12-02

修复扫码登录后一直停留在 MOMA logo 加载界面的问题。

### 修复

- **重写 `useFrameStatus` hook，追踪 iframe 内部多次导航。** moma.ke.com 在用户未登录时会在 iframe 内部连续触发 3-4 次完整页面跳转（moma → login.ke.com → SSO callback → moma），每次都触发 `load` 事件。旧 hook 把第一次 `load` 当成"已就绪"，实际上那只是中间的登录页，且一旦设为 `ready` 就再也回不去了。新 hook 会累计 `load` 次数，等 **5 秒稳定窗口**（期间无新 `load`）才判定为 ready。
- **Redirecting 中间状态：第二次及以后 `load` 标记为正在跳转。** 面板把全屏 spinner 只保留给真正的空白加载期（`loading`），一旦发生过至少一次 `load`（哪怕还在跳转）就换成顶部轻量 banner，让用户能看到 iframe 内部的实际内容（比如扫码二维码）。
- **延长默认时限。** `DEFAULT_WATCHDOG_MS` 从 12s 提到 15s，`DEFAULT_BLOCKED_MS` 从 30s 提到 60s，避免慢速链接误报失败。redirecting 期间额外给予 30s 缓冲（总上限 90s），SSO 往返时间长也不会被误判。

### 状态机

```
loading ──(1st load)──▶ 保持 loading，开 5s 稳定定时器
loading ──(watchdog, 无稳定)──▶ slow
loading ──(blockedMs, 无稳定且无 redirecting)──▶ blocked
slow ──(2nd load)──▶ redirecting
redirecting ──(5s 无新 load)──▶ ready
redirecting ──(blockedMs + bonus, 无稳定)──▶ blocked
ready ──(终态，重试才重置)──▶ —
blocked ──(终态，重试才重置)──▶ —
```

### 新增

- 中英文案 `redirectingTitle`：首次打开提示需要扫码登录。

## [1.0.1] - 2026-11-27

修复面板在真实 DSH 里停在加载态、侧栏图标持续闪烁的问题。

### 修复

- **面板注册的 meta 只保留宿主认识的字段。** 之前 `main` 与 `sidebar.panellist` 都多带了一个 `locale` 字段。宿主不认识它时会一直等这个面板"就绪"，于是主区域永远停在自带的加载壳（大图标 + `Loading...`），进不去面板。
- **面板组件改成稳定身份。** 之前 `main` 的组件是在 `slots.inject` 回调里现写的内联函数，回调每跑一次就产生一个新组件，宿主把它当成另一个面板重新挂载，iframe 跟着反复重载——外部表现就是一直加载、侧栏图标一直闪。现在元素与组件都在 `apply` 里只创建一次。
- **侧栏行注册带上回收函数**，槽位重建时不会累积重复的行。

### 新增

- `npm run test:pack`：把拉起 `npm pack` 的用例从默认回路里挪出来（默认 `npm test` 从约 11 秒回到约 1.5 秒），CI 仍然会跑。
- `npm run test:browser`：零依赖的浏览器布局检查，用本机已有的 Edge / Chrome / Chromium 经 CDP 量一遍真实布局；找不到浏览器时跳过。
- README 补充：三个可选对照脚本的路径怎么找、DSH 升版时的跟进流程。

## [1.0.0] - 2026-11-27

首个版本。

### 功能

- 左侧导航栏的 MOMA 入口（`sidebar.panellist`）与主内容区面板（`main`），两者用同一个 id `moma` 关联。
- 三段式加载反馈：加载中显示进度提示；超过 12 秒给出不阻塞的「仍在加载」提示；超过 30 秒才判定失败。
- 失败提示卡提供四项操作：在新标签页打开、重试、复制地址、仍然继续——判定本质上是猜的，误判时不能把可用页面盖死。
- 运行时覆盖：`window.DSH_MOMA_WEB_URL`、`DSH_MOMA_WEB_WATCHDOG_MS`、`DSH_MOMA_WEB_BLOCKED_MS`（需在 DSH 启动前设置）。
- 中英文案随 DSH 语言切换；失败提示用 `role="dialog"` 加 `aria-labelledby` / `aria-describedby`，出现时把 iframe 移出 tab 序列。
- 零依赖测试套件（`npm test`）与 GitHub Actions CI。

### 设计说明

- **不提供宿主侧配置项。** DSH 以 `{ name }` 激活客户端 bundle，插件行里的 `config` 到不了浏览器半边；写在 `cordis.patch.yml` 里的开关不可能生效。要关掉入口，从 profile 移除插件行。
- **文案的唯一来源是 `client.js` 里的字典**，不再保留 `locale/*.json` 副本。
- **iframe 只申请 `clipboard-read`、`clipboard-write`、`fullscreen`**，不下放麦克风 / 摄像头 / 屏幕采集；也不加 `sandbox`，理由见 README。
- **图标内联为 data URL**（128×128），`assets/icon.png` 与内联副本由测试逐字节比对，只换图不改内联会直接挂测试。
- **`Config` 是零依赖的 Standard Schema 实现**，不必把 `@deepseek-ai/schemastery` 带进用户 profile。
