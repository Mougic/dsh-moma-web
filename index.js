/**
 * dsh-moma-web — host half.
 *
 * This plugin is a pure web-entry panel: all UI lives in `client.js`. The host
 * half exists only to make the bundle loadable; it registers no tools and
 * forwards no data between MOMA and DSH.
 */

import { object } from './schema.js'

export const name = 'dsh-moma-web'

/** No host services are required, so the row loads even on a bare profile. */
export const inject = []

/**
 * Row configuration.
 *
 * DSH validates this through the Standard Schema interface, so it must be a
 * schema — a plain object here would throw `Cannot read properties of
 * undefined (reading 'validate')` and take the plugin row down at load time.
 *
 * It declares no fields on purpose. DSH activates a client bundle with
 * `{ name }` only, so a row's config never reaches the browser half; anything
 * the panel actually reads (the address, the two timeouts) is therefore set in
 * `client.js`. A knob here could not take effect, and an inert knob is worse
 * than none — to turn the entry off, remove the plugin row instead.
 */
export const Config = object({})

/**
 * Activate the host half.
 *
 * The panel itself is contributed by the browser bundle declared in
 * `package.json -> dsh.client`; nothing on the host side needs to run.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 */
export function apply(ctx) {
  ctx.logger?.debug?.('dsh-moma-web: host half loaded (UI is provided by the client bundle)')
}
