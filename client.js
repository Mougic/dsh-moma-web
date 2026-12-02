/**
 * dsh-moma-web — client half.
 *
 * Contributes one entry to the left sidebar (`sidebar.panellist`) and the full
 * content-area panel it opens (`main`). The panel renders moma.ke.com in an
 * iframe and otherwise stays out of the way: it never injects into the framed
 * document, rewrites its requests, or proxies anything through DSH.
 *
 * A frame that refuses to be embedded fails silently (a cross-origin error page
 * still fires `load` in most browsers), so the panel judges the outcome by
 * waiting: a spinner while loading, a non-blocking hint once the wait looks
 * long, and only after that a full notice with the ways out.
 */

window.__ModuleLoader__.load({
  id: 'dsh-moma-web',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports

    const React = require('react')

    const h = React.createElement

    /** Shared by the sidebar row and the main panel it opens. */
    const PANEL_ID = 'moma'

    /** Dictionary namespace owned by this plugin. */
    const NS = 'dsh-moma-web'

    /** Services this plugin needs from the browser context. */
    const inject = ['slots', 'locale']

    /**
     * When to admit the wait feels long. Not an error yet: the frame may still
     * be downloading on a slow link, so this only adds a non-blocking hint.
     */
    const DEFAULT_WATCHDOG_MS = 15000

    /** When to treat the load as failed and offer the ways out. */
    const DEFAULT_BLOCKED_MS = 60000

    /**
     * How long an iframe must stay still (no further `load` events) before we
     * consider it stable. moma.ke.com chains several full-page navigations on
     * the client side when the user is not authenticated (moma → login.ke.com
     * → callback → moma), each firing `load`. A single frame can therefore
     * legitimately produce 3–4 consecutive load events before the user's
     * session lands and the SPA stays put. This window lets us wait for the
     * chain to finish instead of mistaking an intermediate page for a broken
     * one or, worse, flashing false success between navigations.
     */
    const STABILIZE_MS = 5000

    /**
     * Extra headroom we grant the blocked deadline while the frame is still
     * navigating — login flows can legitimately take longer than a direct
     * page load, so we extend by this amount instead of firing a false
     * failure notice on a slow SSO round trip.
     */
    const REDIRECTING_BLOCKED_BONUS_MS = 30000

    /**
     * The address this panel loads.
     *
     * DSH's client bundles are activated with `{ name }` only — a plugin row's
     * `config` never reaches the browser half — so this cannot come from the
     * host row. Edit it here, or override it at runtime by setting
     * `window.DSH_MOMA_WEB_URL` before DSH boots (e.g. from a local extension
     * or a custom profile script).
     */
    const DEFAULT_URL = 'https://moma.ke.com'

    /**
     * Permissions delegated to the frame.
     *
     * A dashboard needs the clipboard and fullscreen, nothing else. Device
     * permissions (microphone, camera, display-capture) are deliberately not
     * delegated; add them here only if MOMA grows a feature that requires them.
     */
    const IFRAME_ALLOW = 'clipboard-read; clipboard-write; fullscreen'

    /** Keyframes for the loading dot, plus the reduced-motion opt-out. */
    const KEYFRAMES =
      '@keyframes dsh-moma-pulse{0%,100%{opacity:.3}50%{opacity:1}}' +
      '@media (prefers-reduced-motion: reduce){.dsh-moma-dot{animation:none!important}}'

    /** Ids the notice points at, so screen readers read title then body. */
    const NOTICE_TITLE_ID = 'dsh-moma-notice-title'
    const NOTICE_BODY_ID = 'dsh-moma-notice-body'

    /**
     * Resolve the effective URL, preferring a runtime override.
     *
     * @returns {string} the address to load.
     */
    function resolveUrl() {
      const override = globalThis.window && globalThis.window.DSH_MOMA_WEB_URL
      return typeof override === 'string' && override.trim() ? override.trim() : DEFAULT_URL
    }

    /**
     * Read a positive millisecond override off `window`, or fall back.
     *
     * @param {string} name - the global to read.
     * @param {number} fallback - value to use when unset or unusable.
     * @returns {number} milliseconds.
     */
    function resolveMs(name, fallback) {
      const override = Number(globalThis.window && globalThis.window[name])
      return Number.isFinite(override) && override > 0 ? override : fallback
    }

    /** @returns {number} milliseconds before the "still loading" hint. */
    function resolveWatchdogMs() {
      return resolveMs('DSH_MOMA_WEB_WATCHDOG_MS', DEFAULT_WATCHDOG_MS)
    }

    /** @returns {number} milliseconds before the load counts as failed. */
    function resolveBlockedMs() {
      return resolveMs('DSH_MOMA_WEB_BLOCKED_MS', DEFAULT_BLOCKED_MS)
    }

    const zh = {
      panel: 'MOMA',
      loading: '正在加载 MOMA…',
      slowTitle: 'MOMA 仍在加载，网络较慢时可能需要更长时间。',
      redirectingTitle: '正在登录 MOMA…首次使用可能需要扫码',
      frameBlockedTitle: 'MOMA 页面无法在面板内加载',
      frameBlockedBody:
        '目标站点可能返回了禁止嵌入的响应头（X-Frame-Options 或 Content-Security-Policy），也可能只是没有在时限内加载完成。你可以在新标签页中打开 MOMA，功能与独立访问完全一致。',
      openInTab: '在新标签页打开 MOMA',
      retry: '重试',
      copyAddress: '复制地址',
      copied: '已复制',
      continueAnyway: '仍然继续',
      openExternalHint: '也可以在下方手动选中地址打开：',
    }

    const en = {
      panel: 'MOMA',
      loading: 'Loading MOMA…',
      slowTitle: 'MOMA is still loading — a slow network can take longer.',
      redirectingTitle: 'Signing you into MOMA…first-time users may need to scan a QR code',
      frameBlockedTitle: 'MOMA could not load inside this panel',
      frameBlockedBody:
        'The site may have sent headers that forbid embedding (X-Frame-Options or Content-Security-Policy), or it simply did not finish loading in time. You can open MOMA in a new tab with full functionality.',
      openInTab: 'Open MOMA in a new tab',
      retry: 'Retry',
      copyAddress: 'Copy address',
      copied: 'Copied',
      continueAnyway: 'Continue anyway',
      openExternalHint: 'Or select the address below and open it manually:',
    }

    /** Inline styles, so the bundle needs no CSS build step. */
    const styles = {
      root: {
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
        background: 'var(--dsw-alias-bg-base, #ffffff)',
      },
      frame: {
        display: 'block',
        width: '100%',
        flex: '1 1 auto',
        minHeight: 0,
        border: '0',
        margin: 0,
        padding: 0,
        background: 'transparent',
      },
      loading: {
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '10px',
        fontSize: '13px',
        color: 'var(--dsw-alias-label-secondary, #4e5969)',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        pointerEvents: 'none',
      },
      dot: {
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        background: 'var(--dsw-alias-brand-primary, #165dff)',
        animation: 'dsh-moma-pulse 1.1s ease-in-out infinite',
      },
      banner: {
        position: 'absolute',
        top: '12px',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        maxWidth: '90%',
        boxSizing: 'border-box',
        padding: '8px 10px 8px 14px',
        borderRadius: '10px',
        border: '1px solid var(--dsw-alias-border-l1, #e5e6eb)',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        color: 'var(--dsw-alias-label-primary, #1d2129)',
        boxShadow: 'var(--dsw-alias-shadow-l1, 0 4px 16px rgba(0, 0, 0, 0.1))',
      },
      bannerText: { fontSize: '12px', lineHeight: 1.5 },
      notice: {
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: 'var(--dsw-alias-bg-layer-1, rgba(0,0,0,0.04))',
      },
      card: {
        width: '100%',
        maxWidth: '520px',
        boxSizing: 'border-box',
        padding: '28px',
        borderRadius: '14px',
        border: '1px solid var(--dsw-alias-border-l1, #e5e6eb)',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        color: 'var(--dsw-alias-label-primary, #1d2129)',
        boxShadow: 'var(--dsw-alias-shadow-l1, 0 8px 32px rgba(0, 0, 0, 0.12))',
        textAlign: 'center',
      },
      cardTitle: { margin: '0 0 12px', fontSize: '17px', fontWeight: 600 },
      cardBody: {
        margin: '0 0 20px',
        fontSize: '13px',
        lineHeight: 1.7,
        color: 'var(--dsw-alias-label-secondary, #4e5969)',
      },
      actions: { display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' },
      primary: {
        padding: '8px 18px',
        borderRadius: '8px',
        border: '1px solid transparent',
        background: 'var(--dsw-alias-brand-primary, #165dff)',
        // 品牌色在深色主题下可能变浅，文字颜色跟随主题而不是写死白色
        color: 'var(--dsw-alias-label-inverse, #ffffff)',
        fontSize: '13px',
        fontWeight: 500,
        cursor: 'pointer',
      },
      secondary: {
        padding: '8px 18px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l2, #c9cdd4)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary, #1d2129)',
        fontSize: '13px',
        cursor: 'pointer',
      },
      hint: { margin: '16px 0 0', fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #4e5969)' },
      addr: {
        display: 'block',
        marginTop: '6px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '12px',
        wordBreak: 'break-all',
        color: 'var(--dsw-alias-label-primary, #1d2129)',
      },
    }

    /**
     * The packaged icon, inlined as a data URL. Embedding it keeps the mark
     * independent of how the host resolves package assets, so the sidebar row
     * never renders an empty box.
     */
    const MARK_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAADxbSURBVHhe7b0JlGxpVSZa6mrb1w/txQNslbZfN/1EW2jek1ZbXAo2rYiC0oKgoNU2BThQqFUigmhxQaCqbg333hxvznNkZkTGPM8RGZHzHDnPc+QQOcY8x37f/s+Je2/RtC3dVVBVxl7rW/+JyCkyv29/e+//nDj5UCUqUYlKVKISlahEJSpRiUpUohKVqEQlKlGJSlSiEpWoRCUqUYlKVKISlahEJSpRiUpUohKVqEQlKlGJSlSiEpWoRCUqUYlKVKISr+I40+u/P7YY/IX0lPfR7LjrTn4h0JGfD3TmQ4Ot2UnH11Mz3j84Hre9BZ/6XdJXVOJVEfFh01vTs77n8guDq8WloTxtThJtAZsTRBvjROtjwCjRwiDlx22p3KzXFZ3wPOJT+V4jf4tKvBJjT6F4bTbkfTK/GLimgxAIB+lLw0TzAaI5P5XmfFSa8VBp2kXFSSeVxu1Ek8C8nyjkp9y4cyY25PqA/O0q8UqKy2nr2woLvhk6mCNaHaP8fLBQWAgWaHGIShBACQIoMma9VIAA8hBAftJBxQk7lUZtREMmoikXBOGk1Kiz1mg0/jP5W1fiW4kPf/jD32O1Wv+pz7fzfVVY8dRLXl+vR8y/XFgbOaKtKcrNBXLxKW/0cswZSc34UrQAAcwNUjE0SIVZHxVmJAHkQD4LoDABjNmoOGKhQtBIxIBTZIas9nWl8g3yj6jENwvT7OwbXftH7zXt7D1mOziocZ+caBwnJz7LQXjWdBieNx4cTJkODpzGvb1e5fra86rNtT/S72+/U7u8/Dr5W/xvx2VA+/7i2nCM1ifoZNCyezHiOI6Ouy9SM/5kPhQolBYCEvlAftYPAXiogEzPIfPzTD7KQB4CyI9YqTgEEQQMVPTrifB5SZ9hZMWp/xH5R1WCY/Tg5G3+k8gXR2NJt/c0cu47u6CRVApIUzAeJ8/1Ndkvzsl6FiFzJEKWc+DijMwXETKcHlH/7lahb2MtrNnb1Qysrj6qXlr6Mflbf8uRmnD8bnF1OJ1ZCOT3vYb1DYcmdOgzbiWmvDFaGIH1D1FhHsTD+hkFCKBYFgCIzwK5cRvlUAJywxbKQQB5lII8RJBjEcAp0kHr1GXQ9a/kH/mPM9ZLpX/qC0c+Onh8rrNv758aV9av9Curx4aVtYjzMFzygGjnyQnZjo/JdHRI+sMD0hwckHpvj5Q729QP9G1vUu/WOvVur1H/3iZpTg5Ie3xAfRsr1+qdzQHT9sZv3njoxnfLP/J/GvFx6++VVocL2aXh4qHftL3p0Myv2dWhk4DlIBcayhdDw8j8ABVk4vMzwDTbPwQwyQJwUA6Zz8iOWigLAWSCZiGCbNBE2UGIwAcRTHkoM2ydvRi0/6j8o//xBBF9t3lp48Pq2QVb39j0aovbH3ymr7/jZndvW43eZFROz664jk9LrtMzsp2cgvwTMobDpDs8JA1EMHCwT8r9XVLs7pBiZ4t6IIDuzTXq2limrrVF6lxbIMX2CmmOdkmzu07andVB3frCh+Qf/z+M1JT994rLwUJixhvfcmoWt926lV23fgMusJmZC6ZpaRTZH6Q8OvuiyHrUfpCfB5n5STes30VZJp6tf9QqBJBBD8DIDpklBEyU8Rko62URuCkVMM8c/mMSgWNt+52a2fneRpvLc7O7r/NGfdOdv6mpe+7zt+587TmVurttcGjIuLFz6jm/IvsJLP7oFOSfkC58TOrwESkhAiVcoH9/n3p2d6l7e5s6tzapY2OdOteXQf4SwCKYp86VEPWszpFmf510e+uk31yyG1cXfkZ+KS+I+ITld0prI/nYlDuxbh2Y3XZpF9j2T4fsh7EJzzUtjlAR5LP1i+wH+XlZAFL2swCcIJ9LAGc/BMDEy8igF0DGUxoiyAxCBH6IgJ0A00EmaJl91ZeDRaLX6KZCX2y2ex1PdiraP3vz2b99/Kln//ZGY2v1zZ6+tpt9qo5mt9+tW9sKOyOXJUfkkszHZ2QKn5IBDqA+OibV4RH17R9QL8jv3dunru0dkL9F7ZvA+jp1rK9S6+oysEBtK/PUsRyCCOaoa2mGegHDAYSwtRA3bSz+tUql+h75pT10NmT+QGljLJOc9WcWjIrRGW33YBj2fz7qPMrMDebyC7B9rvui45esvzAlZ/+0G8cACwAlIIsGMDtqpwzqf2ZYQnqIiYcIeEU5EAgYhQgyXi0RhJMPvIpF4F7f/UnN5JyuSmeyPn7z2S//5XO3bnz5bsvtJzsUTdUGi7ZtcGSkf3phxbIXvnKeXpXskSuygHzjUQSZf0rawxOJ/IMwKfYOkPl71L2zD/K3qW1jk1qBlvU1aoUAWlZXqGVlSQigDQ4gBLA8SwoIoGdxggbWZ8l6CCGszHoa1tf/bXrK8e782nAiFfInly3KiQlNp3fLqV1ITvkShaXRYmF+GJaPzMfIJ417EvFFWQA5QTwAEeTQBGZBZgYCSI+AfIDXNDI/JYiXHCCNXiA1aKQUGsKMV4dyoCGCc2R8xrlL16tMBIHwyX/Rzi7OVWmMpi9U1X39iYam557sUjTdVKg62vzDQ9qVzX3j9uGl/fii5DqPkfX0GjX/All/RtpwhNSHEVIdnMLyj5H1YZB/gMzfo06gY2tXEgCyXwhgdZXa1laoHS7QsbJI7bIDdAMsAMXiJPUtjpN6eUqIYHB2eKy0EjzJLQZowzEwP2dQDK/alLMXo85IaWkExPOoJ417RXnWzzNE3ZdrP0hn8jn7c9wDQABpIQBYviwAdoEkmsFU0EJJCCAlCyAJB0j5dZT2QQRuFgGax1eTEwwenj1qWtk+ek6pVd9oaL7zXL+m+9aArq/e5rZ0jUxNmkC89zJJbsAaiZLp+IqMx5fI+gsQf04DQP/hGWw/gobvGFl/BPIPQT6LgB1gj9o3dqh1bYNa1tZAPgQA8ttAfseyVAK6liGApVlRAvoXp2lgaYp06/NkGvdORCZsh7Q1TskZd+J81H58PmI/Ss36Uvn5YLG0OCSILwnLl8gX9R7EC+sH+Zz9OZl8Jj43zj2AAwKQsl5YPgPHSZQANHyUFIAAUAKSQGJQT0kIgEtBxqNGOcDXDsIJXukiGAxHHrNthtPVWrOR63yN2WlsC4yNdI/OzenX94/Ne5GEIxIjG2A55qy/RtZfk/7oCp3+BbL+Ap3+Ocg/Q9ZHQP4JdW0dgfSwQMfmIer+HrWtswA2Qfw6sIasX6GOpQUA5C8y5qgHAlBCAJrlGTJtLpJlcnD0ZNQyl1rw5jML/lJxCR394iDR8hDR0hCJTR7e5ZvzQgAPkM/Nnsh6BsifAETmS+QzMg8III2MR4OHYwslkPkJZH5cRoJFgDUZYBfQwwW0KAUQgRsiQBOZCZheuU7g2z39jC98Sb1jcysNVp+9zT8+NLCwtW3Zv0w4juMlVyRFzrMMWU7iqPMxMoRjpA9HkfXXAgMHV7D8C1j+Bcg/o66dU2T8KTL/hDo3IAKgA2hbPwD5EMHqNrWvbIL8NWT9KnUuLlLXwjwsPyTQv4RJAHDsrpBt0u+fMnQYz6Yc0cxyoJRbHqTcAsidd2PE8wA+Ks1hnUWdn/UAaPC40WPygTyDs543fTjz5ezPYv6XyIf9ywJgy+fmL8mED4F4iCAmBGCkuHABCCBokEWAUoB+gJ0gK0SA74Pp4BW3T2BePXjYd5Ig49pR1LgWPrXsXMSd4XjBeQLSz7PI+AxZj1PI+LggXncYQ5MXQ9ZHSbUP4vck9O5dUg8E0L1zDvIjyH4IYAsusHkMARyj44cQ1g9B/j7I30HN30LWr1Hn0gqyfpG6FxZQ7xdIuThPariB93CTrBNBc+fNG18e0bQPnk46zvKrQ5Rd9lMW5OfmnLB6O8h3gXw3ZnwXCHdREeAdPqnWM5Dp4oQPSAf5GRCfZoD4lICNUqj7KRYAMr9s/5IDAAEcswhkAaRAvhAASkEKAkiLUqChtCyCpN84dTE4+MoQgXlp/53eSDrpQ3bbD6N590maXJEcOU6Z9DRIT2GmTyLbgcM4yAcOYqTeZ/KjsPwo9e0BOxDADsjfPkfWA1sRkA4RbMIJNuECIL9jLUxdQOfyAYCmECLoXFpH5q+g219GzV8C+QukRTnwhXfJOj2qf/Zzf/bHmobnuubtytnYvDdVWAlSBtmfDSGL5xyUn7PB7q0QgAPEO8TOXhGkF0E6r3ySJztpFwLI8vzODR9IkjLfcY/8pCyApAx+LgE3iIv6z44glYMEeoByL5AahAh8EAH6AS4HKY/2nghSg6aZA5/1X8p/5pdnqMYXf8i+H9sMRIkcRwmyHaGxAyyHcINDJjwloDtIgPAEDezHBdSAci+GrAd2Y6TciVLv9jX1bMEBtiCCTQZcYANYhwg24ARrcIEVTASMJQhgcRez/hbsfoMUC2vUt7BMSkCztEz+w31yhCY1n/rtX39fw1N/86RP2ew4mXBECmvDIN9PmZCbMiA/N4sOfMaCDDeBeBMEYKOSIJ5hpyKf5eMZX0Ain7NfOMCY1PknRbcvCaBMvniMRjCJEZBFIJFvlnoBJp+nAc5+9AFJQBIAuwEAEaS8LAKIyGeY3nQ4flD+c7/8wrxx3sfk20C2BUSbD9PIdpB+kCLtfoo0+2mQnQLpSVLtJUB6AoQz4gK9O3FSbMdIsRUFWADXIP6KujcuAfQCEED3GvqB1VPqXj2h7uVjkH+IbN+H3e+QYn6T+hfWSTW/RqrQCmkgAP/BITlDs+qH3/tL73ri8T/6zEDDrfZ5jHnRkA/ZP0QZ1PscBJCdQVZPW5DZZtg9BDBuoOK4ER25lYroyvncfgHIcHN2j3jUaPmYrT85IkMIQCZeAM8NSSJIQATiGKsQwCBcAAJICOJ5GpDWNI+HEIJwAeEGkggwLfjXrdaX36lk89Lpw+5IkUwHIB0wgGzdQQbEM9I0sJci1W4KRCcF+oDenQQpGNsJ6t2CADYZsgA2IQAZ3esQAdCzBidgAaxAAEsYCRePkO0HIH6P+ud3STm/RQPzG6QOrZFubpWCe2HyzM+rfvPnf+anH3vkYw/fffrGM6O67sGzSfdVZikgsj8bwijHtZ8FMCUJoAiUxiCAUQ2VIAQat1BxzEp5EM5n+QQwr2fGIADOfoZo/MpCkIgXfQCQHsHzEEYCfUCcXYDdAIizC6AHSKAsxGH/nP0sBNR8AeEIEEESPQELIOlWCREkfPrhLUPvv5D/9N/56B2d/xf6rei+9bRE+h0Qv5shzV6G1IAKx8rdNJChvu0USJeg2E5SDx53byWR5QkQjce8bsAFIIKejShIv0aNB/lA1+oliIcAVs6pZxkCWDwG8YfUN38A8veQ8dukntskXWiDjPPrNLR3Qv75lf5feNtPvPmjH3jvrz/5xc9+fqDpdtfekPWwuDFGWYx82RBq/yw6eZCfn7IK8vMTyP4xPZWY/BE1lYY1RKNGPIYwxvBxPsULEjIQgOj0ufYDKX4MQXAP8AIByC7A5AsBiCkAfQD3A4B4DiKIwQXiYmPovgDisiASLAI0hUnXACVcSqIxfJ1bN7iubH15OIF6OfKs9ZxoYAsWv5OhgZ0s9cvoA3q3MwIKiEOxnQbpKUF+1yawAQEw1qW1az2OBi+O54G1KHWuQgDLyP4llIEllIHFM9T5CNYT6p0PU3/ogFRzu6Se3Sbd7BYZQ1vI/DPyzm/0/eJb3vKj//nnf+Ydf/Hopz7ZcPPvnp23q2cTi0OF3DIav5CP8hjxcjPo5gX5yH5Yfp4xoqXCkJqKwQEqBVRUGtJCBHCFEROcQRJCTpzp4xM+3AAi+2UIAYimD5B7As54IQBR9yXiWQDlppAFwOUgJsoBxkI/1rIA0BvEIYAEXCDpggjQFCac/UIESY/Ov2o0vl6m4TsT6vm9Nyk3ElcDe3nq38xQ/zYTngPRWYHurQzGtyyQQUcP8jfTIB7rRhqNXEqgq4x1fpxAdw8RrMYx1kUx08MFZAEoQH7vQgQN3inIP0bmh2lgbp80s3ukndkm/ewmBXfPyR1aV7797W//4Z//qbf+9KOP/MHvPvOlLzzh6Gs1HI05znIrI5QG+VmQn+fr96Zh5xMgFMQXYPv5ET3lgmoqBAaIACGAQWTdkI5oGE4AEdAohABB8OVeORCdg71nACnjJbJ5ZYcQTSAEkBIikCETz6skCgDOUC4HLAIBiKDcH3BvkMSImHKjHMAJ0m68PpSipNfo+46KoG/5/Kb+hKh3PU29GyAfRCuY7E2QD0F0AZ1lMOn4vI41YJWRxDFIX0lJx4yVJB4j+5chguUY5vkoABdYuADp57B8CCB0gsw/RuYfkXpmn3Qze2SY3qbA9gVq/pb1Xe961w/91Fvf/Lb/+ru//ZtffPwzn+5vuNM+79AsR+eC2cwin85F9otdPL5qBwSKjIYAhvUC+aCGioNouvz4I/tQd30QAD/Gx0rDBoCFwMDXQQDidC8yXYigLABR/++TLqaAsgAYTL5whfsQQmCAfC4HCfQFwhGEK+BYbgqTbskJhAgwkSR8Jo9LpfrnMiXfvtAMz/1g9/L1cd9OEXUapK9nUbuR7RsgHrhHNojvkI/bZNI7VlPUjmMGk96xnKC2JWT9MsrAUgJ2H0OdBxbQBC4g++chgLkzEB+h/rlTUs0cg/wjkH9I+uldCmxeki+063388S++8U1vfP2PffQjH/jVT3/qkYdvf+WJLwW1isHtQdteYm6olA0FKTnhus5MOPJZNHY5WGke5OdHDJIAkOmlICzfj9rvBflukM/wAAEtyoIeYBFgTBzC1yFz+YofBm/3JodR37GWG0DuAb5RAFLtl0XwoAC4HPAKEcTE3oBMvnADSQAJjIbsBEkeD9EYprkxxCQS8+ht1u6qH5Cp+fZE5/ThI8q9EsjMAFnYN1aIoE2sGZCbplaQ3QriGW14zM+1gXxGK0hvB+FMejtIb1uMY0XmY+1cAPnzUeqZh/3PXVDf3CX1z0IAsxGQfwrLPwb5R2SYOSA/JgR/aD90+/bdf/3ahx76Vx963/t+6Q8f/tgHn/jLP3+st+5O87LHtHUxE0xm5kfQ+A2Vzkfdz6CLP+a5PgcrZ/KLQD6oo8KglkpMvg8Z78Efl5sudz+VXKi7PpQEPz4e0EEEcAwIoQCi8vIFH2LLF4IQAgDxaTgCo0z+N4OU+WWUy4IM3jBiEXBp8EkC4H4gjrFQlAOvBiVBJTnBpBMfN2p3fDvfJ9Pz0kfn0rWhb5+obRnELjPhGWpbyVAr1hagdSWNlZGlFhy3yp/XtoTjJQhgEQJYAvmLSZCP44WERP48rH8OU8AsxsDZS2Q+k38BnIP8CGmmT5H1J2Scxpi3cEbBheOISuf4D3hJP/Tb73//uz7+e7/3W3/9mc98Ctn/d67eDvvRqO86FRqj0uI4ZaYDl9se24+nh61DNIv5H5mcRyYXhpD9AWQ3C4A3Xhj4w5YcvUAflZwAOwE+ToMQgB+AEIQIkPV5WD+f+ePmTpz1w6yfhgjukf3AMYvj/nRwXwQS8ZIIyoIonzQCubIIAG4IxQaR5AIpl4qycjmIeowtEjsvcXT7Qv+yNRS9aF/LUzOIbQapjNYlEA+Sm4EmkMwfa8FzLeJjwGIZcIEFYB4CmEfjFwL5IdT/kER+z2yUFBBAL9A/c0X90yB/+kwm/5RM08dknzyk0aUzcvpmPomX9H++8x3v+KmHP/KRX3/0E5/42Ff/6q/+svP2843TZt3M1cxIMQMB0NocJSaCen79aLa+RPxGDvyBC0MArF3KfhDsgwMI8tEA2vqIbBCBXQZ/DMTz5xUhBBZNAVlf4KYPhJUFUCb7Hrky4eXnvxHljJdEUCYfQFmQSgD3BNwLYAXxCYyFYpeQzxmwCPB6M1wOUNauXPrH+Xd8SaNj8uSjnRsFagSRDSCyEaQ2LYJ0oFlG0wIDAsDHm+YhEHxuCz6vBc+1zoP8EFaQzuS3z6Hxm0sAEMAMBAAopkH+NJN/AfIvSDN1RrpJZP7kMVknDmhs5ZqCkztmvJzvf+tb3/oT73n3e372U7//Bx964vHP/lnTM8/c8fUq3MdjwVgqNEnZmREqhCboIuB7L7/+Q5vyx3ODxgTBrtnGC5zRILcIW2UHKCGrig4lBADrt/ZKsCjgAsg0FgmLpSwAfH0OWZqBmPjUL3f8gtQHIMgvC6Cc+XwsQ5AuTwYP9gJxFgWIj4P4B5vBhLxjyC7ADWGKgekgj98Bz8VPnJZ/z7/nSxatUxfVndtE9SDvLrK4AWQLgOhGQbx03Ayym/k5kN0A0puxtjDmkkBCFgBcYBbWP4u6j8zvFuRHqW/qinonYf0T56SZPCPtZIT0E8dknjgk92SYRmaO0gN9tl/Cy3nDr/zKr/zHj3zwI7/6uUf/9JP1T918Xt/aql53u3dj05OlxOQosn+B4qMBrfTqpUh4jDU05aOiB9aP8aokAPKdyHw77N4mwwIRWOAEVgAfI9RgFoBwAHTqeSCDrp0v/c6y/YvtXhkg+wV2/wDhYgqQH0uEl7NfQgyiEnsEDBaAAG8MSaUgCaQ88iaR7AIJiJb3CKIe9YD8a774cePGje+G/fva1iEAEHk3lIIIMnR3DiTjuBHHTH4D1iagEcdNIL0JH2+ahQjm4AizIB9f2yaAEjADAUwj+4FuoG8KAphE9k9ckBoC0I6fkX78lIzjx2QbRfYvXlNgZMOCl/O6X/y5X3z77/yXD73nj//bJz72pc9+/nFja6dh3upYi4yNZZNTk0Tzs5SeHAvvuVxvkn4DKY6s1jfkPJYVGnZQ0Q7iHbB3OzKcybdKxJesIN8M4s1wABMcACIosUtwM8i9AMjPsQCQmRk4AfcBKVkE7AS8BSwaQSGAbxABC0CMjfJkUEbZAXgF+eVpgMuA2Cl8QABiIpB7gSQEkHQOiGsJ0CDmj7xm7ote/Kg3B19bP3l50LhUoDoQyqgHwSyAe+CMZ8xBDCwMfE4jwAJomk1S80ySWhkQQjuTP8WIkQJr3yQEMAH7B1Tjl6QdOyfdaISMoydkGzki98gBTYfOyWqe+DRezo988H0f/OVPf/LTH/2rP/2LP7l14+tfCyp1IwfBsdj1+GSxNBei/Oxs7Dw48svSq39hXLusP1Pw287IZwHhyG6gZMVqhgDMMvkmGUb0ACwCb7kMsAD04o0eWXYAgK8AEuf+eQW5LADpjCCfC8DMPiSdE2BIIpDKQplwyRnwWJDP4yCIZ+sXG0JlF2ABsBB4EpBGQuECLABZBLxJFHPrnpF/zRc3WgO7P1k3dZXirK8DmbVlEYBogVkIQEYDYwYOMZ2kRqxNQDOO24DWKYx+k8h+oBvomUhQ70Sc+seR/ePXNDB2RRpAN3JBpuEIWYdPyDl0RIHRIxoe3kk9+1TtO9/whh/4f37nQx/7tc89+tgf3/nq0097+7SD297hs+vxWaLlNcpNh67O/CO/Ib/0bxqXZvM78x5zmPwQgQnEAyUhAD6GCBhGFgCy3wgBoNbedwA9HMAoCQCEZZD5fOVvmeDyPoCU/YAQAh7LRJf7An7837kAC0DO/PtgQUgOIO0JAGJzSE0J9C0JvDbuBYgvMnGpp1U3bnyv/Gu+eNEyefaf7s4lC3Ww8hoQWYNMrgWxEtJUN82EAzi+i+camHw8bsLK5LeA7LZJ1H0Q3jGOxg+k94zHqXcM2T8aI+VolFQjV6QeuST90CWZAVvgjByBE/IMhml8IkKjQ9uL7/2Fd//kz739597+yO8/8qEn/uILf9H+fF1zyOLdTM6tEK3sUHZqfuI8MPkf5Zf990bcZnhL1m7wkRcicBklN5DFQEZZAAasBpQCzjAWADeOsOT8PQGYBPlcAu4LgB1AdgFBeFkMkjjK5DPE+QE8Lme/JATOfkwCIF6UAdkJ4l6pBAghCAFoQL6a4iCfTxrlUaYSTlXy0KJ9s/wrvnhROxT+ANt7DbK+CoRWA7VAzRQDxINcRt2kdNyAtQnPtzBAfiuIbwPaQX7HGLJ/FAIA+YqRGPUPR2kA0A5dkT54RabBC7L4I+TwRcjjPyW//5Dmpi5p1Ltue+PrX/9jv/Ebv/Xux//ozz91+8tPPatr6HJsu0euMqH1ncRY6K98tapv6a4cH1apvifmNH4y5zTNkNMAkiEGB6zewNnP5GPVQwAYD3lUZAGUYMU5WLKYAkCaKAE8DrIAmGABB8DbxHJDyLbP5QHHohw8KABAsv77m0LiKmKQn7rnBuUSwA4AIYgmEHBphQDicAJ2gSxKxIVT/z7513vxomHk6A8aFwpUBcKrBRJUA6JrQHTNBMoByK2bgABwXD8uoREfa8baCtJbQXbbKOZ+EN81EqfuIdR+oA9QBa9JHYySbvCaDH5kv++cbN4IuTwg33tEQV+YFievaci+on3da773J37/gx/9jZt/89Uv6lsUN31K/ae2/KO/cuma+t/aF1epVN8b85jfmbHqv5Cx690FfV+ejCgLLACgxJ02v5FDuAAcAKSUS0CWs5xJE9leFgA7AESAHkA6lssAf47cA0hCkB6XRSC5AMh/gQBAfrkcCAFIJSDxgAPEHZgGeFoZMlPUbfhv8q/14kX9+MnHGkJ5qgLRVeNJqgL51SCWya/B41oZ9WMMCABrA9A8irqPx60gv2MY1j+Euh9E3Q+i7gMqf4zUvmvS+a/J6EP2ey/I6ob1Ax73KQVcRzTkPqQlNIdD1hXd677/e3/8Ux995EM1X731zJTeZ0lMbz+Xmtl+10Mf/vC9t3z9r8aV2fz/pUy6z2csOj8EUGABiBKghwjwBxYCAEQPIARgoiyI45NCD575k5pAWQBAgiEawQcFUBYBgO8hCUBuCpl8WQDSaWIp+++NgsIBdCAfAsDrioN4FkCcRTqMUdJr/oT8K714UT98/P462DmTXgULrwbZ1bwCgnyQXQey60YSVI/17gh6ABw3A204bgfxnUOw/QAyfzBK/YMxGvDFSOOF9XuvyOC5JBNgdV+S3XVGbgey33lCQecxjTjDtIT+YMSybH/zG9/4ts98/E9+/86NZ54eUzrmaeGIstNblBpdnokFZz7x0I2H/sFvCS9Hwqh9T8GitxdNmiJ5bBgJ9SAd2aTHH1QPAegAHhVhuYTMu9cDcAkAcfwOoHLjx6TyCaEy+fdEwFleJpxLBWe+aBwlAQjyWQi8ov4nuAcQApDsn6cAPuZrBpMeiIH3AlgATjXFUJ5YCEkIIY/XduHUfkT+1V68aBg8emfVWKxQBQHcQd2ugpUz+TVYa2HpEiCEYTgA0IhsbwKaQXwb0BGA9TP5yPg+ED/gBfkeZD4DpBtdIB+wO8/J5cCEZo/QoO0Eth+mMcchLQ6e0YR1ff63fu3X3v1nH3/0480362rHVc6ZM/9CLjG8TMXxNaKxVcr4ptzHJt9b5Zf998aqQvH6jFnXRGbUfBdPAyDYAKININ/A5DNwDAGU7FhZAKixRSAPQkQJkAXAbwUTtV6G1Pk/IAAhkHLmc7mQjvk5vmSsPA2wEGIgP47MZ/sXF4+CeGkMNIgRkK8PEOTzKWIuASA+gSY1g2MIonDu0P+DmuBvKe46l37sTuA8UY2afgcNmxABSK9h4lHHa4MxqgPRd2HvDUAjjlsYOG4DOgZR933o+D1xUrph+4DOBfJdV2R0gnzA5rggpx3Wbz0D+Wc0ZDulYdsRjVsPKQQ3mLFtR7/82Jce/vwfP/Zo2zP1dyc1ntB5cKkQG1rCH2yW0u4pWOAi5bzjR6c276/KL/2bxola8aaMQT0tMt6M5s7IxH8D9IAOfQCEUOIpgEuAIF8njYFwAN4FFG8FE6eC2fbLIiiXAakUcBmIByGKoEQ8nzji7BfkB3iV6v+9PqAsgHLdFyVA2gCSun8Nar9MvugB1JgCdHAD9fGyVvui3TLnXtSqfK+BADarJ7J0Cw3bnWEIAMRXo47XILNrQXA9iK5Hpt/FceMgyA+AfBx3+FH7vej4QbrSFacBJ2wf0Dlg/XY0fQ4mH9lvPSe3OYJGPEIBiGDYekpjliOasoRpznpA6+4TUtZobj7xp3/5WG9Vu2LeNLxxObxK0cAC6t4MsmGS0vYREDVGefdw9Njgebf88l8Qhzrdj+aNugVyWSWSDWp0/ACvgnTOeobkAiW4Ae8DsAPwiaH8IETA5wLENrAVDgCUrwWACKSdPol4fizGQiab+wAIQHIC2frxmAUg9gBAuLTC/mUBpIT1S+cBpB1AHcXxOpj8hJsbQBaBVAYIPz/u0urkX/NFj++qDVzaayeLdCsAASDjq1DLa1DLa/xRqvZFqQ72Xgt7v+uPU5MP9o/jNlh9hxvZ78K450TH74iSGtDao6S3ofGzQQDWC7JjdVnOyQsBBIAhiGDEfEITpiOaNYVp3rxPO55zGu+fCT75uS9+3taqcux6ZmPRkTWKDoYggGnUwHFK20YoZ/LB0kcpY/HvL6nN/7f8+kX42tu/L6XTetBkgFwmHVmtA7mi5g9QSasSIA1WDbp/LW8EoQR48LnIPj55xA6QhQCyQgA2OABntNT8pUacIuslAfBjBpcB6TmpFwBk24+Jmg/7l20/6ZeyX+wByNbPs38ctT8G64+7IQb0IaLzFxtBEAD3AHCCIl7DqU39sPyrvvhR7Qo/Ww+XvYVx7TaIZwFUy+RXo5mrZXii1ACbb/Yw+ch+kN8F4hWCfFi/HbXfBvu3RslkuSaz5YrsgMt8SV7TBflMZ0IAw6YIjRlPaMpwRCHDIS0b92kNIlgz7cSVz7fVz2jcM1cja6WrwBJF/XPIiqn7AjAPUsHoAWHjFNfaX3CCJKHTfR5NBkhH3deBVB0LQE2lctazADTIeBYA134NbwXzuQCIhOu/GAGlrWA+D5AFkSwAMQbKdn/P9h8gXPQFZfIFJAeQTv5ITV8Z5eYv5eOmjzt+2D/buxAAnxbWUhQCiLELcC+AtYiSFHXqNses1pfuCqF65+GH60ZSID9Kt0H8HaxVGOFqIIAaEF8H3GUBwN6bkfHt7gR1Az1O1H4Qr7THJfItUTKaQT5gM12R03hJHtO5IN9vPKOgEbXfGKEJwwnN6sO0oIMA9Pu0qt+lPVuYZvvGl9ZNg8up8U269s0L+4+5JijpGEMJGKYsBJA3emHrXiri+HTA+h5+/Yd9fT+a02jPyGgC0SBeCwFoJSGwAASEA7AAYP8QALEA+OQQXywitoKNKAF8Mqi8Dcw9wIME38/+sgAebPLE7A/yyyWgvP0rrgTiEoDM53lfCIAhOn6p808i++Oo/0x8FBkfQ18irhp24XcYc9G5x/yngqiXKmr00z/yvPP0vDqQpFsY3W55r+kOuvhqN0QA1LtAPohvclxTGzK+wwnykfW9IL0fGLDFSWuNkd4MAZiuyQIBOIzX5IYAvIYLGjQg+/Wo/XpkPzClO6E5TZgWNYe0okUPoN2lLd02beo2Cpv6sd1oYD4fZwG4plAHxyhpG6W0dQglwE85g4eKWjfGtzFKDbiM/PpTSu3nyGoH6RjztDqJ/LIQWARcArjuM/EMLRxACwHwfM0lwKelghgBDegBYP8gjXsAvheANNLdF8B9yNkuCLcKy+e17ABi5ueMF1kv2z4yv2z/5bGPa39C7PpJdT8GB5CO8frHnHAEg9e6vs430nxp47bzWFs/WqDbmNnvuK+oCl08k1+Lhq4exDeC8FagE9nejaxXgPg+kK4CNBZkvwnWb46R2Rglm+GanIYr8ugvyQ8EgKDunEa0EZrUntK0+oRCA8e0rD6kVfUebaq3aUe9QQfaLdoemE+d26euk54Zijpg9bD+pHWY0uYg5Yx+yuvcVNS4QKKHcqg9O33mf5cZ0HvICPvXwgE0BmQ5MloNa1eXMx/QMOl9EADAPQDvBPIFIRAAbwOz/UsCwAQgOwDX/3ubOjLx90qA3PWXxSB1/SwC3gvA18oCkDp+gC8DE40f135+nyBWtn5u9JjwcuMnr9z4QSxbOzbbv5Ypemnjjn3n43WBNN1G137HCQGA+BoQX2+/prto7JqAdpDeBfK7Ued7Yff9IH9AkB8jI4g3I+uZfJce0F2itDLxVxTUXtKI5pwm1BGaHojQ3MAJLaiOaEV1QGuqHdpUbtKeaoMOVWsUHlilsHoml3BNFxL2UYpbhigJZIwByup8lNe4qTQAAaicINhNl73mpwtK7T6pMe+rTSAeAhjQUUklC4DrvpprPjJfjawH+aSGACzIfnkHsCyAXIAvJpXOA7AAmPz7XX1ZBFJJkPoBWRRCIPw5EsT5A3yPe9u8DN7pE7t93PFz5kubPmXy+bIwLgNMfhGvAT3I8ZHT8tMyPS991DvmfvC29eSoCuPcHYxwNfYrqrVe0V109I0gvBW23gHSu4Ae2HwvoETWa0C4gck3xMiKYzsI92ivyKe5okH1JQ1pQP7ABU0AUwPnNKs6pXnlMS0pkf3KfdpQ7tAWC6B/nQ6VG3SsXKOTvkW6UM+g7o9RApmfMgUoo0P2qz1UAPFFJp/R76Bcj+miqNBnS/1GPGcE+QasLABktgoCGGDiGUy8JADRAPL8z9mPHqDA458sAHEhiFwCRAMI4jnTpXovkV92AjEF3BOIlP0895fP+zPxfPVPufaLM37C+qWOP8aEg3je+IlBBCyGIoSTC9qiBy4dXx317Y1a+/HzTYEC3bFcUA3Ir7dcUiOIbwHaQXgnCO8B+gzIfmBAj5FPB+vHatXHyI7VBQH4QLof5AcHrkD+FY0PXNKU8pxm+s9ooT9CS33HtNIfpo2+Pdrp26G9vi066NukcN86RfrW6Kx3gc670QAqJ9H4wf71PsqqvZRXuqnQZ6ei0k4lrKVeG6ELJVKA+D5kvpLJ12NFVvej7vcjy/tBuBKED0AADBWO+TwAN38efA7qv3QdAO8AGigtNoEwATDxIFPUc5HhDCZf2v4VDsDHQhiyANj2ATH3C7svky/ZfpxnfXYAFgDbP+o8Ex8Vma8R9yDOBe2xiMv+fpmSb290Onf+Xb31PFlnRe03XVIDxrcW4xW1oqPvwNqFut4jyEftB+EaXYwMEIBFi7oPOLXXIvv9amS/EtmvvKIxrBP9FzTTd0Gh3jNaVJzQiuKY1hVh2unZp72eHTro2aajnk067Vmj855lulAs0FX3HEU7pijVN0o5/SBlYfs5ZHyhz0b5PisVFRYqKawg3wwhoPZDANSHJlAJAfSxADD69cH6e3up2A/SVSBdBTGoFFTi/X9+rwBfOApi+FKwAs/+IJ+vBuYSIIgEhADuZb8kgrhYy89LApFEwF0/gO8nneiRsl68MxhjX5zP9AnyZQEw+XCha5AvNZ/WZNhm+M7+H4JG02Fjmy9HtejcG/UX1Ay0gfhu/RUpkN29ILwfRA8AWg3sH7BqouQA3Opr/F2vya+8pmAfsr8P5PeCfMU5hRQgv+eMlrtPaK3riLa6Dmmne4/2u3fpuHuHTro3KdK1Rhddy3TVtUjRzjlKdkxTsgUjYHeAchoPZfvtlOu1Uh4ogPxiDzKfs78X9q+AABSYAHoZqO19yP4+EN4H8uECpGQnAJD9Jc58NICc/QUIIMcOgLqbA4li+xdkcBMnkV8mugwm+j7xjBg/h88XtZ+zXxYAv/GDa764OYRc80XXDwGwC7Ag2AH43ANqfv7IaXzpNnv+odGqnn9Tg+nsvMkcp0YdHACNXDuaum4Q34ss79di7gfZahCvV8P+ARvgArwDUQoMgHxk/lAvrF9xRdOKS5rrOaeFrlNaAlY7j2mz44i2uw5or2uPwp27dNK5Q5HODTrvXKOrzhW6bg9RvG2WUu3TlGkbp2xDgPIdXAIclEfGF7otVOjhFbbfg6xXAN0gvgfdfzcyuwfZr0DGKxRCBAQRkHABCECc/QP5YvtXGv/ERSAgjq8E5ps+8oUgfEOo8hQgkS41hVIZkIi/LwiIgQUjaj/bPts/7/Ejy3mPX2z4gGz8TOmaP9735/P+8rmHoDl/7rF8XKbgOx/N2r0vdDky1KQ5ozY0cx3I9h5AAZKVanT+IFqDYwOEYMXqwGOPCpnff0UBkD+M7B9F5k+B/NnuC5rvQvZ3Rmi5/YQ22o9opw3237ZP4fY9Om7fpdP2bTpv36CL9lW6akf2t0EArdOUap2kHByg2BCkYo2XCs1oAFH3C90mCMAIB5AF0I25vxtZ3wNSIYBSN7JfAbIVIL5XFkAvrJ+vD+T3CSDrWADS6V/pCiBh/yBRQBAsZf4LarxMvEQ+f/w+ypd88/2BpPsCsAB4q5cbPnmfH7VenOkTq1aMnCg3hXOP8eVDPodSOfJ/tGjC452WDLWgc+9EQ9eDZq4XUKmQ/SDbAJhxbEPGu2D53v5rCvRFReaP9FzRRM8lzfRc0FxHhBaA5bYIbbSd0nbbMe22hmm/dY+OWkF+2w6dtW+C/A26bFulaMsCxVtClGyeokzzGOUbh6lYHyCq8VHptoOKTRBAH2e/DgJA1nPmdzHpyOx7gAB6QLhwAJDPZQANIBMvNn44+5GRedg/j3188qdMvpjfQb7U3UtZfp9w+Rgf58u82PaFOLBK1/th7pcFcO+9f6Lrl6/yEc2eOLUL4YmaXzh36R+R/+wvr+hQbv1sq/Yi2YEs71ReoKReAZc0gFWLTDeAdIsSAgDcyHgvEOi9piHY/hjInwJmWQDtnPkRWoMANluPaUeQf0CHcICjNhbAFp23rdNV6xpdt65QvHmBUk0zlGmcoFzDCBXrgkS1PqJqN9EtCOCmmYp3jVToReOmQOZDBCLruzDydaK+dwE9ILunR2S9IJ/t38bWL5FfPvefA+5v/LAA2PolAdzPdlg+kyxDuhCUBSELQIhAbv7wvcRdQGQB8ClekfFMOsQnRIDjHJwhPWgunttfpuSXo121+Vi/KU3daOaYfBXIV/dfQgAXZIAIrCDfgdXTe0k+2H0AhA+D+HGsU92Y+TvR/IH8JZC/3orsbzmivZYwHTTv0yEc4AQCiEAAF4L8VWT+EiWbQpRuwPhXP0qFOmR/7SCVqlxEt51Ueg4j300TlZ5E7a7D+IaGr9iD2RlZX+hUUpEF0A3LR+aXmPx+rEy+GT0BWz9f9uWXr/wBxHsAkLEvyH4hgDL5Mh4QAD+WLvjkJpEFANL565D9SdH8YdyTLb/83v8EGk5xdo8zX/xcU+HYqn7xL+96KaJ74KBNZy6gl7rACH1BaqwsACNEYUPWO0G+B6T7gQDq/UjXBU10ndM0k9+BuR/kr7Qi+1tg/c1HID9M4eYDOm7ZodMW1P6WTbpuXqFYyzLInwf5s5SpH6dcLbK/JgjyvVRE5tPzIP9ZC9HT6PafQrP3VRBeC/Ix+hVg+QWQX+zizAfhbP0sABYCn/dHMyaNfDzz83sApff/3bv8m8lnAoUAJPuXSgATXm7+mHQJYpePITKfbV+yf1HzxbwvNXxSzZdcgK/u5f8skvEZihGr8pVBPodKpXpNj/LIbjTmSIk5Xg0RaAGj4oJsyHQn4AXxfhAfBMY6zmmyHdnfdkYhEL/UekbrLRHabj6mvSZY/12Q37hPJ82o/c2bdNW8TtHGZUo0LVCycQ7ko/OHAPIQQKlqEJnvptLzEMCzmPlvYtx7CjX/KVj510Dsl3sgAmR93wBcAOR345ibv95ukN9NRd7xkzNf6vhh+eLCT2nPP4OMFff5ZwEw+ajLKZQBJlyaAGTCUfvvCULO/LLlS+Sj7ssCkN7sKTkA7/RJc79G3DK2iO9zbtW9tGf2Xop4vtn+f6nUJ8NWU5HUmOW1GOuMgBU27wR8yPZgB+wf5I+3n9FU2znNtUAAzae0DGw0HdN24xHtNxxQuGEfAtijSBNqf+MGXTetUQwCiDfMU4qzvw72X4vmj7P/jl8IQGT/M2aiJ/VU+rpMPkBf6aHSlzqoUNsHJ4AjiOxnQBi83y8u9QK46WMBcMfPti/GPrgASOOdPwYLQIx+LADuBWQhSJOAPBby57AjQACi4ZMh7fVz3Qe46wfZPOPzOX4WAf/M4rCNLryWz8p/0lde6PUrP6LuPwnadHnSdJ6RAaOdFcS7QPogMj6ILB9Ftk+0wP5bWQCY/ZtOaQXkswB2WADI/vBd1P7GbYo0YO4HrhvXKdawTKm7qP3I/nQN5n5kf6E6AAdA53/LhdpvE7Wfvs7Wj3r+VdT5r2HO/wo6/BvdVPrbdogAxyoe/5D5fLUPiOBmj4kvYeWbQPC/ehP/6QtZLzZfZPIlsABALK8Ai6Bs+ZI7SCVC7BHwMb6ez+uL58sCEBs7yHxe8fP5Qg/+OelBUyniNDwm/ylfuaGoN79WrzzVO3UZMkIAlvZTcqHG+2D1Qy2nNNYcocmmCM1ADPM4Xmw8plVgC+Tv3j2kg3pkf/0OndzdpEj9Ol3Wo/lrWKHoXTR/9SFK1U5SpnqMcjXDlIf9F1kAz6P54+zn2v8kshm1n74K8v8OhH8FdR4uQF/ukNAMcfBbwWDzEvES8kDOrxE3jWABlN8Aen/2t4hVjHICku2XyZcEIX2MN3pEsycynu2eVzz2Akw8Jo0YHCDq5svLeHPJWgjbNHzTi1dHNDb+4T8xDxw/58QY6Oq+JjuaO0/rCQ3B6kebTmgKWT8LEcyj5i81hGmt4ZA2kfm79Xt0ULdLR7Ugv26dzurW6LKOyV+mWN0CJepmKVXDAhilXPUQFWD/hdteIu78n0b2o/GjpzDKfZ0FAAcQAkCt/7sulAcl5Z5UZKJPtP9ZZtb7NzTlJOKM58ZPnOnDyAcBZDEBsADyQZCPMsDX/okrf0Awj4FSPZeyXyoDeE70BZz5kgikbd6y1QNc40XXL628xcsOwN87N2TNX73cNnlerLAo9z/mUpzvjvanyY+MDzSe0CiyfbLhmGaBUNMRLdUf0lrdPm3V7dF+7Q4dVG9RuGadTmvW6Kx2VRJA3SLFa+YoUT1NqWrYfzVnfwDkQwDPoQF8Bs3f08hqjH70JMj/OrK/LICnsd5GU/esaiZyU/Eu+aU9lB12fEX8f19xqxi+8QM3fiAF4DUXlO4BIBrAIXYAbgRh6YCwdrm2C8gOIGxfnN2TyBc3c8Aqbe2CfO72sXLt542l3PCrmPxyGJrG/o23J9w90nmBmT9B4yB+8u4RBBCmELBUf0CrNbu0BexXb0MAGxSuXqOTqlU6r1mhy9pFuq6eo3jVLCVZAFXjlKkakQRwy0/FZx0QgDz6PYnm70lYPAuAhXAbtfxZ5UW6SvPlqUbXf/f+wVTQ9rfCCfg/fHLmswugFGThBDmIIgMi+ZbuaTiCuMe/yGwQCrHw8YMCYFGI8a5s+0z6A4SLMQ8rN318qznYfvrUZfqv8kt59ceQYufXJ3tO/CGMgasdcZprgAiQ+Yu1e7RSvUMbVdu0U7UJEbAAVum0apnO7izSRVWIrkB+rGqaEkDyzjil74xS5k6A8s97qCAEYKXSUzz+QQDPwAVug9Cbykz6eXXH0bPKn5RfwjeNhM/y13y3LeJ7ADL5sgCy6AWyIDsNIYh/7ADCy5s4DHHNniwAcS6fnwf54iYOMuECfMxiEM+h0cSEAPKTe+aBF/8tXC/7oIe+a7Z3/7dCHWFLqPUwt9MZpU30Ams1B7R+Z5u272zS3p0NOqpCCbgDAdxeoMvbc3R9RxJA/M4UJW+PUvr2EGWe91P2loeKz/P2L7K42kNUZaPM06pw4llV7fHzyp+Vf+r/NOJew2dpFGVkiMc/LTJfS2mxQgBYkwKSCMSbNZhoFgGXAn7Mdo/npIs4pTt5icu3xCoJgMXAb97MjTiiYdd3+Hz+yyEmFYs/O9+x/bWNlr3xtbqdVBjN4Tmmgov6I9T9Xbqu2aBo1QrFqlH/qxfQ/IUoiz6gVDNDVDtN1IC1cYoKNX5K37JFsrUOTeyO7hPLt7p/WP4R31JEfcbH+R830Qi6crhABpkswGLA4zQLQEAWAD5WvmWLdPs2CUy02N6ViRcXdfIJJr65ZNB6cujSf9Nb1/yjDb6lyUrbyr9fbVr6xObd1epw45btuH555bh2/jxSPZc8r55NXVbPpq9qJpLXtROxWPXoYbJ+bCrdOKqK1nq+cnnX+4HdBtv/EunfGNc+w5/kRy15GjGLUsAOkAHZLAT+P3/8Xz3EP3ZgIYjuXrJ2Jllco1+2fVkA4oIOJn/URvlh28Ghy/gO+UdV4u+LqUbjP1vunvzh5abxNy/Vet6yUO35f1cbfT+x2zX2b+YVwddaq6pesmvgr33mj+bHbdf8v/z4jhsi+0H2PfKF1XPm3yefu/vyXTskUbA4+PP0RPwv5oLW1Quf6R/0ruVKvAwiOmR7R37UNk/8PwQxITD5khOAVBYCiE17+Y6dku0z4fcEIUSho1IQPcW4mzeQLMe+b9N1+5V48eLQpX1ddtz5JISA+dUHG7djTJT3Bh5wAQlwCKwsEH6zBo27KBOw7Ub9lj9/6KEb3/JNKyrxMoqzIduPZ8ccT2dH7avZEVuRpjFtTGPygLXTJKYPHiF5Q4n/mdSgKZMK2EaTQ47HT32+H5K/RSVeDbFu7f6B+JTn3Qmf8XOpQXN9JmjrTg+aujOD5ra4W/dkImj9RHLM+x8a/7Dxn8hfUolKVKISlahEJSpRiUpUohKVqEQlKlGJSlSiEpWoRCUqUYlKVKISlahEJSpRiUpUohKVqEQlKlGJSlSiEpWoRCUqUYlKVKISlajEixsPPfT/A+/xkqUgm18dAAAAAElFTkSuQmCC'

    /**
     * The sidebar row glyph. The host draws the button, tooltip, label, and
     * selected state; this returns only the mark at the requested edge.
     *
     * @param {{ size?: number, active?: boolean }} props - requested edge in pixels.
     */
    function MomaPanelIcon(props) {
      const size = typeof props.size === 'number' && Number.isFinite(props.size) ? props.size : 18
      return h('img', {
        src: MARK_DATA_URL,
        alt: '',
        width: size,
        height: size,
        draggable: false,
        style: {
          display: 'block',
          width: `${size}px`,
          height: `${size}px`,
          objectFit: 'contain',
          opacity: props.active ? 1 : 0.92,
        },
      })
    }

    /**
     * Track whether the frame actually came up.
     *
     * A cross-origin frame that refuses to embed fires `load` on the error page
     * in most browsers, so the reliable signal is the absence of a successful
     * load — first after the watchdog, then after the deadline.
     *
     * moma.ke.com adds one more wrinkle: when the user is not authenticated,
     * the iframe navigates through a chain of 3–4 full-page redirects
     * (moma → login.ke.com → SSO callback → moma). Each navigation fires a
     * `load` event, so a naive hook that treats the first `load` as "ready"
     * actually surfaces the intermediate login page as if it were the final
     * app — and once that happens the status never recovers. Conversely, a
     * single deadline that starts at mount time fires in the middle of the
     * chain and declares the frame blocked while the user is actively logging
     * in.
     *
     * This hook counts `load` events and waits for a quiet window
     * (`STABILIZE_MS`) before calling the frame stable. Redirecting sessions
     * (2+ load events) get an extra blocked deadline so a slow SSO round-trip
     * is not misread as failure. The full state machine:
     *
     *   loading ──(1st load)──▶ stays loading, stable timer arms
     *   loading ──(watchdogMs, no settle)──▶ slow
     *   loading ──(blockedMs, no settle, no redirecting)──▶ blocked
     *   slow ──(2nd load)──▶ redirecting
     *   redirecting ──(5s quiet)──▶ ready
     *   redirecting ──(watchdogMs+15s still no settle, stays redirecting)──▶ redirecting (banner stays)
     *   redirecting ──(blockedMs + bonus, no settle)──▶ blocked
     *   ready ──(final state, nothing changes it)──▶ —
     *   blocked ──(final state, retry restarts the effect)──▶ —
     *
     * @param {string} url - address loaded in the frame.
     * @param {number} reloadKey - bumped on retry; restarts both timers.
     * @param {number} watchdogMs - when to raise the "still loading" hint.
     * @param {number} blockedMs - when to declare the load failed (no redirects).
     * @returns {{ status: string, onLoad: () => void, onError: () => void }}
     */
    function useFrameStatus(url, reloadKey, watchdogMs, blockedMs) {
      const [status, setStatus] = React.useState('loading')
      // Refs, not state: timers read them synchronously and must not race with
      // a state update queued by `onLoad` in the same commit. They also let
      // `onLoad` reach the stable timer across render boundaries — it cannot
      // close over a `let` inside the effect because it is declared outside.
      const loadCountRef = React.useRef(0)
      const redirectingRef = React.useRef(false)
      const settledRef = React.useRef(false)
      const stableTimerRef = React.useRef(null)

      React.useEffect(() => {
        loadCountRef.current = 0
        redirectingRef.current = false
        settledRef.current = false
        stableTimerRef.current = null
        setStatus('loading')

        // Slow hint: still not settled after the watchdog fires — but only if
        // we aren't already in the middle of an explicit redirect chain, whose
        // own banner is more informative.
        const slowTimer = setTimeout(() => {
          if (!settledRef.current && !redirectingRef.current) {
            setStatus('slow')
          }
        }, watchdogMs)

        // Base deadline: blockedMs without any redirect bonus. If a redirect
        // chain has started by then, this one is suppressed — bonusTimer is
        // the real arbiter for redirecting sessions.
        const blockedTimer = setTimeout(() => {
          if (!settledRef.current && !redirectingRef.current) {
            setStatus('blocked')
          }
        }, blockedMs)

        // Final backstop: blockedMs + extra bonus for SSO round trips. Always
        // fires last, so it catches both plain slow loads and long redirect
        // chains that never stabilise.
        const bonusTimer = setTimeout(() => {
          if (!settledRef.current) {
            setStatus('blocked')
          }
        }, blockedMs + REDIRECTING_BLOCKED_BONUS_MS)

        return () => {
          clearTimeout(slowTimer)
          clearTimeout(blockedTimer)
          clearTimeout(bonusTimer)
          clearTimeout(stableTimerRef.current)
        }
      }, [url, reloadKey, watchdogMs, blockedMs])

      const onLoad = React.useCallback(() => {
        loadCountRef.current += 1
        const n = loadCountRef.current
        if (n >= 2) redirectingRef.current = true

        // Each load blows away the previous quiet-window timer and arms a
        // fresh one. Only a full STABILIZE_MS of no further loads means the
        // iframe has stopped navigating.
        if (stableTimerRef.current) clearTimeout(stableTimerRef.current)
        stableTimerRef.current = setTimeout(() => {
          settledRef.current = true
          setStatus('ready')
        }, STABILIZE_MS)

        // 2nd load onwards: we know a redirect chain is underway. Surface it
        // so the panel can swap the full-screen spinner for a non-blocking
        // banner — the user needs to see the QR code.
        if (n >= 2) {
          setStatus('redirecting')
        }
      }, [])

      const onError = React.useCallback(() => {
        settledRef.current = true
        setStatus('blocked')
      }, [])

      return { status, onLoad, onError }
    }

    /** The full content-area panel opened by the sidebar row. */
    function MomaPanel(props) {
      const url = props.url || resolveUrl()
      const watchdogMs = props.watchdogMs || DEFAULT_WATCHDOG_MS
      // The failure verdict must land after the hint, never on top of it.
      const blockedMs = Math.max(props.blockedMs || DEFAULT_BLOCKED_MS, watchdogMs + 1000)
      const t = props.t || ((key) => key)

      const [reloadKey, setReloadKey] = React.useState(0)
      const [copyState, setCopyState] = React.useState('idle')
      const [dismissed, setDismissed] = React.useState(false)
      const frame = useFrameStatus(url, reloadKey, watchdogMs, blockedMs)

      const primaryRef = React.useRef(null)
      const blocked = frame.status === 'blocked'
      // Full-screen spinner only while the very first document is still
      // blank. Once the frame has painted anything — even an intermediate
      // login page — we swap to a non-blocking banner so the user can see it.
      const waiting = frame.status === 'loading'
      // A site can finish painting without ever firing `load` (long polling,
      // late subresources). The verdict is a guess, so it must be dismissable —
      // otherwise a working page stays covered by the notice.
      const showNotice = blocked && !dismissed

      // Move focus to the first action so the notice is usable from the keyboard.
      React.useEffect(() => {
        if (showNotice && primaryRef.current) primaryRef.current.focus()
      }, [showNotice])

      // Let the "copied" confirmation fall back to the button's normal label.
      React.useEffect(() => {
        if (copyState !== 'copied') return undefined
        const timer = setTimeout(() => setCopyState('idle'), 2000)
        return () => clearTimeout(timer)
      }, [copyState])

      const openExternally = React.useCallback(() => {
        try {
          // Resolve the browser window explicitly: inside a module factory the
          // free `window` name may be the loader scope, not the real window.
          globalThis.window.open(url, '_blank', 'noopener,noreferrer')
        } catch {
          // A blocked popup used to fall back to navigating the top document,
          // which throws the user out of DSH entirely. The address is shown in
          // the notice and there is a dedicated copy button instead.
        }
      }, [url])

      const copyAddress = React.useCallback(() => {
        const clipboard = globalThis.navigator && globalThis.navigator.clipboard
        if (!clipboard || typeof clipboard.writeText !== 'function') return
        try {
          const result = clipboard.writeText(url)
          if (result && typeof result.then === 'function') {
            result.then(() => setCopyState('copied'), () => {})
          }
        } catch {
          // Nothing to do: the address below can still be selected by hand.
        }
      }, [url])

      const retry = React.useCallback(() => {
        setDismissed(false)
        setReloadKey((k) => k + 1)
      }, [])

      const keepUsing = React.useCallback(() => {
        setDismissed(true)
      }, [])

      return h(
        'div',
        { style: styles.root, 'data-dsh-moma-panel': '', 'data-moma-status': frame.status },
        h('style', null, KEYFRAMES),
        h('iframe', {
          key: reloadKey,
          src: url,
          title: t('panel'),
          style: styles.frame,
          allow: IFRAME_ALLOW,
          allowFullScreen: true,
          referrerPolicy: 'strict-origin-when-cross-origin',
          onLoad: frame.onLoad,
          onError: frame.onError,
          // While the notice covers the frame, keep it out of the tab order so
          // the keyboard does not walk into an invisible document.
          tabIndex: showNotice ? -1 : undefined,
          'aria-hidden': showNotice ? 'true' : undefined,
        }),
        waiting &&
          h(
            'div',
            { style: styles.loading, 'data-moma-loading': '' },
            h('span', { className: 'dsh-moma-dot', style: styles.dot }),
            h('span', null, t('loading'))
          ),
        frame.status === 'redirecting' &&
          h(
            'div',
            { style: styles.banner, role: 'status', 'aria-live': 'polite' },
            h('span', { style: styles.bannerText }, t('redirectingTitle'))
          ),
        frame.status === 'slow' &&
          h(
            'div',
            { style: styles.banner, role: 'status', 'aria-live': 'polite' },
            h('span', { style: styles.bannerText }, t('slowTitle')),
            h('button', { type: 'button', style: styles.secondary, onClick: openExternally }, t('openInTab'))
          ),
        showNotice &&
          h(
            'div',
            {
              style: styles.notice,
              role: 'dialog',
              'data-moma-notice': '',
              'aria-modal': 'false',
              'aria-labelledby': NOTICE_TITLE_ID,
              'aria-describedby': NOTICE_BODY_ID,
            },
            h(
              'div',
              { style: styles.card },
              h('h2', { id: NOTICE_TITLE_ID, style: styles.cardTitle }, t('frameBlockedTitle')),
              h('p', { id: NOTICE_BODY_ID, style: styles.cardBody }, t('frameBlockedBody')),
              h(
                'div',
                { style: styles.actions },
                h(
                  'button',
                  { ref: primaryRef, type: 'button', style: styles.primary, onClick: openExternally },
                  t('openInTab')
                ),
                h('button', { type: 'button', style: styles.secondary, onClick: retry }, t('retry')),
                h(
                  'button',
                  { type: 'button', style: styles.secondary, onClick: copyAddress },
                  copyState === 'copied' ? t('copied') : t('copyAddress')
                ),
                h('button', { type: 'button', style: styles.secondary, onClick: keepUsing }, t('continueAnyway'))
              ),
              h('p', { style: styles.hint }, t('openExternalHint'), h('code', { style: styles.addr }, url))
            )
          )
      )
    }

    /**
     * Contribute the sidebar row and the panel it opens.
     *
     * DSH activates client bundles with `{ name }` only, so the row's `config`
     * is not available here; the panel's own settings live in the constants
     * above (and can be overridden through `window.DSH_MOMA_WEB_*`).
     *
     * @param {object} ctx - browser context with slot and locale services.
     */
    function apply(ctx) {
      const url = resolveUrl()
      const watchdogMs = resolveWatchdogMs()
      const blockedMs = resolveBlockedMs()

      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-moma-web: dictionary')
      const t = ctx.locale.bind(NS)

      // 面板内容只创建一次。组件身份必须稳定：如果每次 inject 回调都新建一个
      // 函数，宿主会把它当成另一个面板重新挂载，iframe 跟着不停重载——表现就是
      // 面板永远停在加载、侧栏图标一直闪。
      const panel = h(MomaPanel, { url, t, watchdogMs, blockedMs })
      const MainPanel = () => panel

      // 面板 body：占满整个内容区，不给 DSH 任何额外包装。
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, MainPanel))

      // 侧栏入口：带回收函数，槽位重建时不会留下重复的行。
      ctx.effect(() => {
        const dispose = ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label: () => t('panel'),
            },
            MomaPanelIcon
          )
        )
        return () => dispose?.()
      }, 'dsh-moma-web: sidebar entry')
    }

    exports.apply = apply
    exports.inject = inject
    exports.PANEL_ID = PANEL_ID
    exports.NS = NS
    exports.MomaPanelIcon = MomaPanelIcon
    exports.MomaPanel = MomaPanel

    return module.exports
  },
})
