import type { ShareServer } from '@flash-share/server'
import { randomInt } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import process from 'node:process'
import { startFlashNexus } from '@flash-nexus/sdk'
import { startShareServer } from '@flash-share/server'

export interface ShareRuntimeOptions {
  cwd?: string
  host?: string
  port?: number
  /** Directory or file that is shared. Defaults to the current directory. */
  root?: string
  /** Display title of the share. */
  name?: string
  /** When set, requests must carry this token. */
  token?: string
  /** Allow recipients to upload files back into the share root. */
  write?: boolean
  /** Include dotfiles in directory listings. */
  showHidden?: boolean
  /** Expose the share through a Cloudflare tunnel. */
  tunnel?: boolean
  mode?: 'quick' | 'named'
  subdomain?: string
  zone?: string
  cloudflaredPath?: string
  onLog?: (line: string, stream: 'stdout' | 'stderr') => void
}

export interface ShareTunnelSession {
  localUrl: string
  publicUrl: string
  stop: () => Promise<void>
}

export interface ShareRuntime {
  localUrl: string
  publicUrl?: string
  tunnel?: ShareTunnelSession
  server: ShareServer
  stop: () => Promise<void>
}

const SUBDOMAIN_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const DEFAULT_SUBDOMAIN_TEMPLATE = 'fs-{rand:4}'

function randomToken(length: number): string {
  return Array.from({ length }, () => SUBDOMAIN_ALPHABET[randomInt(SUBDOMAIN_ALPHABET.length)]).join('')
}

function resolveSubdomain(template = DEFAULT_SUBDOMAIN_TEMPLATE): string {
  const resolved = template.replace(/\{rand(?::(\d+))?\}/g, (_match, length: string | undefined) => randomToken(Number(length ?? 4)))
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(resolved)) {
    throw new TypeError(`Invalid subdomain template "${template}"`)
  }
  return resolved
}

function createHostname(zone: string, subdomain?: string): string {
  return `${resolveSubdomain(subdomain)}.${zone}`
}

/** Verify that the share root exists before the server starts. */
export async function assertShareRoot(root: string): Promise<{ path: string, isDirectory: boolean }> {
  const path = resolve(root)
  const stats = await stat(path).catch(() => undefined)
  if (!stats) {
    throw new Error(`Share path does not exist: ${path}`)
  }
  return {
    path,
    isDirectory: stats.isDirectory(),
  }
}

/**
 * Start the local share server and optionally expose it through a tunnel.
 *
 * The server owns the shared files, the tunnel owns the public URL. Both are
 * torn down together when the runtime stops.
 */
export async function startShareRuntime(options: ShareRuntimeOptions = {}): Promise<ShareRuntime> {
  const root = await assertShareRoot(options.root ?? process.cwd())
  const mode = options.mode ?? 'quick'
  const hostname = mode === 'named' && options.zone
    ? createHostname(options.zone, options.subdomain)
    : undefined

  const publicUrlHolder: { value?: string } = {}

  const server = await startShareServer({
    host: options.host,
    port: options.port,
    root: root.path,
    name: options.name ?? basename(root.path),
    token: options.token,
    write: options.write ?? false,
    showHidden: options.showHidden ?? false,
    publicUrl: undefined,
    resolvePublicUrl: () => publicUrlHolder.value,
  })

  let tunnel: ShareTunnelSession | undefined

  try {
    if (options.tunnel !== false) {
      const session = await startFlashNexus({
        localUrl: server.localUrl,
        cwd: options.cwd ?? process.cwd(),
        config: {
          server: { url: server.localUrl },
          tunnel: {
            mode,
            hostname,
            cloudflaredPath: options.cloudflaredPath,
          },
          ...(mode === 'named'
            ? {
                dns: {
                  zone: options.zone,
                  hostname,
                },
              }
            : {}),
        },
        mode,
        hostname,
        zone: options.zone,
        onLog: options.onLog,
      })

      publicUrlHolder.value = session.publicUrl
      tunnel = {
        localUrl: session.localUrl,
        publicUrl: session.publicUrl,
        stop: () => session.stop(),
      }
    }
  }
  catch (error) {
    await server.close().catch(() => {})
    throw error
  }

  let stopped = false
  return {
    localUrl: server.localUrl,
    publicUrl: tunnel?.publicUrl,
    tunnel,
    server,
    stop: async () => {
      if (stopped) {
        return
      }
      stopped = true
      await tunnel?.stop().catch(() => {})
      await server.close()
    },
  }
}
