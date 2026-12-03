import { createDrizzle } from '@pepega/database/connection'
import type { RequestEvent } from 'nuxt/server'
import { describe, expect, it } from 'vitest'
import { getTwitchRedirectUri } from '../provider-twitch'

describe(getTwitchRedirectUri, () => {
  it.each([
    {
      name: 'HTTPS through Cloudflare',
      requestUrl: 'http://pepega.test/api/oauth/twitch?redirectTo=/dashboard',
      headers: new Headers({ 'x-forwarded-proto': 'https' }),
      expected: 'https://pepega.test/auth/twitch'
    },
    {
      name: 'direct local HTTP',
      requestUrl: 'http://localhost:4000/api/oauth/twitch',
      headers: new Headers(),
      expected: 'http://localhost:4000/auth/twitch'
    }
  ])('uses the public callback for $name', ({ requestUrl, headers, expected }) => {
    const event: RequestEvent = {
      req: new Request(requestUrl, { headers }),
      url: new URL(requestUrl),
      res: { headers: new Headers() },

      context: {
        userId: 'test-user',
        db: createDrizzle('postgres://test:test@localhost/test')
      }
    }

    expect(getTwitchRedirectUri(event)).toBe(expected)
  })
})
