import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'
import { ShareApiException } from './errors'

/**
 * Extract the access token from a request.
 *
 * The token may arrive as a query parameter, because download links cannot
 * carry custom headers, as a dedicated header, or as a bearer token.
 */
export function extractToken(request: { headers: Record<string, unknown>, url?: string }): string | undefined {
  const header = request.headers['x-flash-share-token']
  if (typeof header === 'string' && header.trim()) {
    return header.trim()
  }

  const authorization = request.headers.authorization
  if (typeof authorization === 'string') {
    const [scheme, ...rest] = authorization.trim().split(/\s+/)
    if (scheme?.toLowerCase() === 'bearer' && rest.length > 0) {
      return rest.join(' ').trim()
    }
  }

  if (request.url) {
    const query = request.url.split('?')[1]
    if (query) {
      const token = new URLSearchParams(query).get('token')
      if (token && token.trim()) {
        return token.trim()
      }
    }
  }

  return undefined
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  if (leftBuffer.length !== rightBuffer.length) {
    return false
  }
  return timingSafeEqual(leftBuffer, rightBuffer)
}

/**
 * Check the request token against the share token.
 *
 * An empty share token means the share is open, so every request passes.
 */
export function assertAuthorized(expectedToken: string | undefined, providedToken: string | undefined): void {
  if (!expectedToken) {
    return
  }
  if (!providedToken || !safeEqual(expectedToken, providedToken)) {
    throw new ShareApiException('unauthorized', 'A valid access token is required')
  }
}
