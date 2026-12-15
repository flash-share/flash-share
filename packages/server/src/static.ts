import type { IncomingMessage, ServerResponse } from 'node:http'
import { Buffer } from 'node:buffer'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'

const ASSET_MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const FALLBACK_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Flash Share</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #111319; color: #ececf2;
             font-family: "DM Sans", Inter, ui-sans-serif, system-ui, sans-serif; }
      main { max-width: 460px; padding: 32px; text-align: center; }
      h1 { margin: 0 0 12px; font-size: 20px; }
      p { margin: 0 0 8px; color: #a2a4ae; font-size: 14px; line-height: 1.6; }
      code { color: #a99bff; font-family: "Geist Mono", Consolas, monospace; }
    </style>
  </head>
  <body>
    <main>
      <h1>Flash Share web client is not built</h1>
      <p>Run <code>pnpm --filter @flash-share/web build</code> to build the browser client.</p>
      <p>The API is already available under <code>/api/v1</code>.</p>
    </main>
  </body>
</html>
`

function mimeTypeForAsset(path: string): string {
  return ASSET_MIME_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

function send(response: ServerResponse, status: number, body: string, contentType: string): void {
  response.statusCode = status
  response.setHeader('content-type', contentType)
  response.setHeader('content-length', String(Buffer.byteLength(body)))
  response.end(body)
}

/**
 * Serve the built browser client.
 *
 * Unknown routes fall back to index.html so the single page application can
 * handle its own routing.
 */
export async function serveStatic(options: {
  request: IncomingMessage
  response: ServerResponse
  webRoot?: string
  pathname: string
}): Promise<void> {
  const { request, response, webRoot, pathname } = options

  if (!webRoot) {
    send(response, 200, FALLBACK_PAGE, 'text/html; charset=utf-8')
    return
  }

  const root = resolve(webRoot)
  const requested = pathname === '/'
    ? '/index.html'
    : pathname
  let target = resolve(root, `.${requested}`)

  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    send(response, 403, 'Forbidden', 'text/plain; charset=utf-8')
    return
  }

  if (!existsSync(target) || !statSync(target).isFile()) {
    target = resolve(root, 'index.html')
    if (!existsSync(target)) {
      send(response, 404, 'Not Found', 'text/plain; charset=utf-8')
      return
    }
  }

  const stats = statSync(target)
  const immutable = requested.startsWith('/assets/')
  response.statusCode = 200
  response.setHeader('content-type', mimeTypeForAsset(target))
  response.setHeader('content-length', String(stats.size))
  response.setHeader('last-modified', stats.mtime.toUTCString())
  response.setHeader('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')

  if (request.method === 'HEAD') {
    response.end()
    return
  }

  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(target)
    stream.on('error', reject)
    response.on('finish', () => resolvePromise())
    response.on('close', () => {
      stream.destroy()
      resolvePromise()
    })
    stream.pipe(response)
  })
}
