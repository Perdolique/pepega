import * as v from 'valibot'

const success = v.object({
  ok: v.literal(true),
  result: v.unknown()
})

const rejection = v.object({
  ok: v.literal(false),
  error_code: v.pipe(v.number(), v.integer(), v.minValue(400)),
  description: v.optional(v.string()),
  parameters: v.optional(v.object({ retry_after: v.pipe(v.number(), v.safeInteger(), v.minValue(1)) }))
})

export async function callTelegram(botToken: string, method: string, payload: object) {
  const url = `https://api.telegram.org/bot${botToken}/${method}`

  try {
    // oxlint-disable-next-line eslint/no-undef -- AbortSignal is available in Node.js and Workers.
    const signal = AbortSignal.timeout(5_000)

    const response = await globalThis.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),

      // Stop redirects on Workers without requiring the fetch_redirect_error flag.
      redirect: 'manual',
      signal
    })

    const body: unknown = await response.json().catch(() => null)
    const parsed = v.safeParse(success, body)

    if (response.ok && parsed.success) {
      return {
        kind: 'success',
        result: parsed.output.result
      } as const
    }

    const rejected = v.safeParse(rejection, body)

    if (rejected.success) {
      const code = rejected.output.error_code
      const retryAfter = rejected.output.parameters?.retry_after

      return {
        kind: 'rejected',
        code,
        retryAfter,
        retryable: code === 408 || code === 429 || code >= 500,
        description: rejected.output.description
      } as const
    }

    return {
      kind: 'unknown',
      status: response.status
    } as const
  } catch (error) {
    // A fetch error can contain the bot token in its request URL.
    const errorName = error instanceof Error ? error.name : 'Unknown error'

    return {
      kind: 'unknown',
      errorName
    } as const
  }
}
