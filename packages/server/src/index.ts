import type { Server } from 'node:http'
import type { ShareRequestContext } from './http'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createShareHandler } from './http'

export { ShareApiException } from './errors'
export { createShareHandler } from './http'
export type { ShareRequestContext } from './http'

const require = createRequire(import.meta.url)

export interface ShareServerOptions {
  /** Interface to bind, defaults to 127.0.0.1. */
  host?: string
  /** Port to bind, 0 picks a free port. */
  port?: number
  /** Directory or file that is shared. */
  root: string
  /** Display title of the share. */
  name?: string
  /** When set, requests must carry this token. */
  token?: string
  /** Allow recipients to upload files back into the share root. */
  write?: boolean
  /** Include dotfiles in directory listings. */
  showHidden?: boolean
  /** Public URL of the share, reported to the client. */
  publicUrl?: string
  /**
   * Resolve the public URL on demand.
   *
   * The tunnel is created after the local server is listening, so the public
   * URL is only known once the runtime has finished starting it.
   */
  resolvePublicUrl?: () => string | undefined
  /** Directory that contains the built browser client. */
  webRoot?: string
  /** Maximum number of bytes returned by the text preview endpoint. */
  maxPreviewBytes?: number
  /** Maximum size of a single uploaded file. */
  maxUploadBytes?: number
}

export interface ShareServer {
  localUrl: string
  port: number
  close: () => Promise<void>
}

/**
 * Locate the built browser client.
 *
 * In the monorepo the assets live in the web package, and in a published
 * install they live next to the server package in node_modules.
 */
export function resolveWebRoot(explicit?: string): string | undefined {
  const candidates: string[] = []

  if (explicit) {
    candidates.push(explicit)
  }
  if (process.env.FLASH_SHARE_WEB_ROOT) {
    candidates.push(process.env.FLASH_SHARE_WEB_ROOT)
  }

  try {
    const manifest = require.resolve('@flash-share/web/package.json')
    candidates.push(resolve(dirname(manifest), 'dist'))
  }
  catch {
    // The web package is optional when the API is used on its own.
  }

  try {
    const manifest = require.resolve('@flash-share/server/package.json')
    candidates.push(resolve(dirname(manifest), '..', 'web', 'dist'))
  }
  catch {
    // Running straight from source.
  }

  candidates.push(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist'))

  for (const candidate of candidates) {
    if (existsSync(resolve(candidate, 'index.html'))) {
      return candidate
    }
  }

  return undefined
}

function listen(server: Server, host: string, port: number): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => reject(error)
    const onListening = (): void => {
      server.off('error', onError)
      const address = server.address()
      resolvePromise(typeof address === 'object' && address
        ? address.port
        : port)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}

/** Start the local origin that serves the shared files and the browser client. */
export async function startShareServer(options: ShareServerOptions): Promise<ShareServer> {
  const host = options.host ?? '127.0.0.1'
  const root = resolve(options.root)
  const port = options.port ?? 0

  const context: ShareRequestContext = {
    root,
    name: options.name ?? 'Flash Share',
    token: options.token,
    write: options.write ?? false,
    showHidden: options.showHidden ?? false,
    publicUrl: options.publicUrl,
    resolvePublicUrl: options.resolvePublicUrl,
    localUrl: `http://${host}:${port}`,
    webRoot: resolveWebRoot(options.webRoot),
    maxPreviewBytes: options.maxPreviewBytes ?? 512 * 1024,
    maxUploadBytes: options.maxUploadBytes ?? 1024 * 1024 * 1024,
    createdAt: new Date().toISOString(),
  }

  const handler = createShareHandler(context)
  const server = createServer((request, response) => {
    void handler(request, response)
  })

  const actualPort = await listen(server, host, port)
  context.localUrl = `http://${host}:${actualPort}`

  return {
    localUrl: context.localUrl,
    port: actualPort,
    close: () => new Promise<void>((resolvePromise, reject) => {
      server.close(error => (error
        ? reject(error)
        : resolvePromise()))
    }),
  }
}
