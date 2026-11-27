/**
 * dsh-moma-web — host configuration schema.
 *
 * DSH validates a plugin row's `config` through the Standard Schema interface
 * (`Config['~standard'].validate(value)`), so `Config` must expose that shape.
 * A plain object would throw `Cannot read properties of undefined (reading
 * 'validate')` and take the whole plugin row down at load time.
 *
 * This is a hand-rolled, dependency-free implementation of that interface so
 * the bundle installs cleanly without pulling `@deepseek-ai/schemastery` into
 * the user's profile.
 */

/**
 * A single field: a type check plus an optional default.
 *
 * @typedef {{ type: 'boolean' | 'string' | 'number', default?: unknown }} FieldSpec
 */

/**
 * Build a Standard Schema for a flat object of fields.
 *
 * Behaviour matches Schemastery's `Schema.object` in non-strict mode: declared
 * fields are validated and fall back to their default when absent, unknown
 * keys are preserved, and a wrong type is reported as an issue rather than
 * thrown.
 *
 * @param {Record<string, FieldSpec>} fields - field definitions.
 * @returns {object} a Standard Schema (has `~standard`).
 */
export function object(fields) {
  return {
    '~standard': {
      version: 1,
      vendor: 'dsh-moma-web',
      /**
       * @param {unknown} value - the raw config object.
       * @returns {{ value: object } | { issues: { message: string, path?: string[] }[] }}
       */
      validate(value) {
        const issues = []
        const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
        const result = {}

        for (const key of Object.keys(fields)) {
          const spec = fields[key]
          const raw = source[key]

          if (raw === undefined || raw === null) {
            if (spec.default !== undefined) result[key] = spec.default
            continue
          }

          const actual = typeof raw
          if (actual !== spec.type) {
            issues.push({
              message: `expected ${spec.type} but got ${actual}`,
              path: [key],
            })
            continue
          }

          if (spec.type === 'number' && !Number.isFinite(raw)) {
            issues.push({ message: `expected number but got ${actual}`, path: [key] })
            continue
          }

          result[key] = raw
        }

        // Preserve keys the plugin does not declare, so a profile may carry
        // extra settings without the schema discarding them.
        for (const key of Object.keys(source)) {
          if (!(key in fields)) result[key] = source[key]
        }

        if (issues.length) return { issues }
        return { value: result }
      },
    },
  }
}
