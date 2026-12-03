import { type RequestEvent, getRequestURL } from 'nuxt/server'

export function getTwitchRedirectUri(event: RequestEvent) : string {
  const url = getRequestURL(event, { xForwardedProto: true })
  const twitchRedirectUrl = new URL('/auth/twitch', url.origin)

  return twitchRedirectUrl.toString()
}
