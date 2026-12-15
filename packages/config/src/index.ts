import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { resolveFlashNexusEnvironment } from '@flash-nexus/config/environment'
import { loadConfig } from 'c12'
import { createJiti } from 'jiti'
import { DEFAULT_SHARE_HOST, DEFAULT_SHARE_PORT } from './constants'

export { DEFAULT_SHARE_HOST, DEFAULT_SHARE_PORT } from './constants'

export interface FlashShareConfig {
  server?: {
    host?: string
    port?: number
  }
  tunnel?: {
    mode?: 'quick' | 'named'
    subdomain?: string
    zone?: string
    cloudflaredPath?: string
  }
  share?: {
    /** Directory or file to share. Defaults to the current working directory. */
    root?: string
    /** Allow recipients to upload files back into the share root. */
    write?: boolean
    /** Token required to open the share. Leave empty to keep the share open. */
    token?: string
    /** Show dotfiles in directory listings. */
    showHidden?: boolean
  }
}

export function defineConfig<T extends FlashShareConfig>(config: T): T {
  return config
}

function assertObject(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`)
  }
  return value as Record<string, unknown>
}

function assertKnownFields(value: Record<string, unknown>, fields: readonly string[], path: string): void {
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) {
      throw new TypeError(`Unknown configuration field: ${path}.${key}`)
    }
  }
}

function assertOptionalString(value: unknown, path: string): void {
  if (value !== undefined && typeof value !== 'string') {
    throw new TypeError(`${path} must be a string`)
  }
}

function assertOptionalBoolean(value: unknown, path: string): void {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new TypeError(`${path} must be a boolean`)
  }
}

export function validateFlashShareConfig(config: unknown): asserts config is FlashShareConfig {
  const root = assertObject(config, 'config')
  assertKnownFields(root, ['server', 'tunnel', 'share'], 'config')

  if (root.server !== undefined) {
    const server = assertObject(root.server, 'config.server')
    assertKnownFields(server, ['host', 'port'], 'config.server')
    assertOptionalString(server.host, 'config.server.host')
    const port = server.port
    if (port !== undefined) {
      if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new TypeError('config.server.port must be an integer between 1 and 65535')
      }
    }
  }

  if (root.tunnel !== undefined) {
    const tunnel = assertObject(root.tunnel, 'config.tunnel')
    assertKnownFields(tunnel, [
      'mode',
      'subdomain',
      'zone',
      'cloudflaredPath',
    ], 'config.tunnel')
    if (tunnel.mode !== undefined && tunnel.mode !== 'quick' && tunnel.mode !== 'named') {
      throw new TypeError('config.tunnel.mode must be quick or named')
    }
    assertOptionalString(tunnel.subdomain, 'config.tunnel.subdomain')
    assertOptionalString(tunnel.zone, 'config.tunnel.zone')
    assertOptionalString(tunnel.cloudflaredPath, 'config.tunnel.cloudflaredPath')
  }

  if (root.share !== undefined) {
    const share = assertObject(root.share, 'config.share')
    assertKnownFields(share, ['root', 'write', 'token', 'showHidden'], 'config.share')
    assertOptionalString(share.root, 'config.share.root')
    assertOptionalString(share.token, 'config.share.token')
    assertOptionalBoolean(share.write, 'config.share.write')
    assertOptionalBoolean(share.showHidden, 'config.share.showHidden')
  }
}

export interface FlashShareCliOptions {
  host?: string
  port?: number | string
  tunnel?: boolean
  mode?: 'quick' | 'named'
  subdomain?: string
  zone?: string
  cloudflaredPath?: string
  root?: string
  write?: boolean
  token?: string
  showHidden?: boolean
}

export interface ResolvedFlashShareOptions {
  host: string
  port: number
  tunnel: boolean
  mode: 'quick' | 'named'
  subdomain?: string
  zone?: string
  cloudflaredPath?: string
  root: string
  write: boolean
  token?: string
  showHidden: boolean
}

function envValue(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim()
    if (value) {
      return value
    }
  }
}

function envBoolean(env: NodeJS.ProcessEnv, ...names: string[]): boolean | undefined {
  for (const name of names) {
    const value = env[name]?.trim().toLowerCase()
    if (!value) {
      continue
    }
    if (value === '1' || value === 'true' || value === 'yes' || value === 'on') {
      return true
    }
    if (value === '0' || value === 'false' || value === 'no' || value === 'off') {
      return false
    }
  }
  return undefined
}

function resolvePort(value: number | string): number {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError(`Invalid Flash Share port: ${value}`)
  }
  return port
}

/**
 * Merge CLI flags, environment variables and the config file into one set of
 * runtime options.
 *
 * Precedence is CLI, then environment, then config file, then defaults.
 */
export function resolveFlashShareOptions(input: {
  config: FlashShareConfig
  cli?: FlashShareCliOptions
  env?: NodeJS.ProcessEnv
  cwd?: string
}): ResolvedFlashShareOptions {
  const cli = input.cli ?? {}
  const env = input.env ?? process.env
  const environment = resolveFlashNexusEnvironment(env, 'nexus')

  const mode = cli.mode
    ?? envValue(env, 'FLASH_SHARE_MODE')
    ?? environment.mode
    ?? input.config.tunnel?.mode
    ?? 'quick'
  if (mode !== 'quick' && mode !== 'named') {
    throw new TypeError(`Invalid Flash Share tunnel mode: ${mode}`)
  }

  const port = resolvePort(cli.port
    ?? envValue(env, 'FLASH_SHARE_PORT')
    ?? input.config.server?.port
    ?? DEFAULT_SHARE_PORT)

  const root = resolve(
    input.cwd ?? process.cwd(),
    cli.root
    ?? envValue(env, 'FLASH_SHARE_ROOT')
    ?? input.config.share?.root
    ?? '.',
  )

  const write = cli.write
    ?? envBoolean(env, 'FLASH_SHARE_WRITE')
    ?? input.config.share?.write
    ?? false

  const showHidden = cli.showHidden
    ?? envBoolean(env, 'FLASH_SHARE_SHOW_HIDDEN')
    ?? input.config.share?.showHidden
    ?? false

  const token = cli.token
    ?? envValue(env, 'FLASH_SHARE_TOKEN')
    ?? input.config.share?.token
    ?? undefined

  return {
    host: cli.host
      ?? envValue(env, 'FLASH_SHARE_HOST')
      ?? input.config.server?.host
      ?? DEFAULT_SHARE_HOST,
    port,
    tunnel: cli.tunnel ?? true,
    mode,
    subdomain: cli.subdomain
      ?? envValue(env, 'FLASH_SHARE_SUBDOMAIN')
      ?? environment.subdomain
      ?? input.config.tunnel?.subdomain,
    zone: cli.zone
      ?? envValue(env, 'FLASH_SHARE_ZONE')
      ?? environment.zone
      ?? input.config.tunnel?.zone,
    cloudflaredPath: cli.cloudflaredPath
      ?? envValue(env, 'FLASH_SHARE_CLOUDFLARED_PATH')
      ?? environment.cloudflaredPath
      ?? input.config.tunnel?.cloudflaredPath,
    root,
    write,
    token: token && token.length > 0
      ? token
      : undefined,
    showHidden,
  }
}

const require = createRequire(import.meta.url)

export async function loadFlashShareConfig(options: {
  cwd?: string
  envFile?: string
} = {}): Promise<Awaited<ReturnType<typeof loadConfig<FlashShareConfig>>>> {
  let configModule = fileURLToPath(new URL('./index.ts', import.meta.url))
  try {
    configModule = require.resolve('@flash-share/config')
  }
  catch {
    // Source tests and workspace typecheck run before the package dist exists.
  }

  const jiti = createJiti(import.meta.url, {
    fsCache: false,
    moduleCache: false,
    alias: {
      'flash-share': configModule,
      '@flash-share/config': configModule,
    },
  })

  const loaded = await loadConfig<FlashShareConfig>({
    cwd: options.cwd,
    name: 'flash-share',
    jiti,
    dotenv: options.envFile
      ? {
          fileName: [options.envFile],
        }
      : true,
  })
  validateFlashShareConfig(loaded.config)
  return loaded
}
