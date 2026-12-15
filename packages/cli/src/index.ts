import { spawn } from 'node:child_process'
import process from 'node:process'
import { loadFlashShareConfig, resolveFlashShareOptions } from '@flash-share/config'
import { startShareRuntime } from '@flash-share/core'
import { cac } from 'cac'
import QRCode from 'qrcode'
import { createRuntimeConsole } from './runtime-console'
import { FLASH_SHARE_CLI_VERSION } from './version'

interface ShareCommandOptions {
  envFile?: string
  port?: number | string
  host?: string
  tunnel?: boolean
  mode?: 'quick' | 'named'
  subdomain?: string
  zone?: string
  token?: string
  write?: boolean
  showHidden?: boolean
  open?: boolean
}

export async function runCli(argv: string[] = process.argv): Promise<void> {
  const cli = cac('flash-share')
  let actionPromise: Promise<void> | undefined

  cli
    .command('[path]', 'Share a local file or directory with anyone')
    .option('--env-file <path>', 'Load environment variables from a file, defaults to cwd/.env')
    .option('--port <port>', 'Port for the local share server')
    .option('--host <host>', 'Host for the local share server')
    .option('--no-tunnel', 'Start only the local server, without a public URL')
    .option('--mode <mode>', 'Tunnel mode: quick or named')
    .option('--subdomain <pattern>', 'Named tunnel subdomain template such as fs-{rand:4}')
    .option('--zone <zone>', 'Cloudflare DNS zone')
    .option('--token <token>', 'Require this token to open the share')
    .option('--write', 'Allow recipients to upload files back into the share')
    .option('--show-hidden', 'Include dotfiles in directory listings')
    .option('--open', 'Open the share in the default browser')
    .action((path: string | undefined, options: ShareCommandOptions) => {
      actionPromise = start(path, options)
      return actionPromise
    })

  async function start(path: string | undefined, options: ShareCommandOptions): Promise<void> {
    const loaded = await loadFlashShareConfig({
      cwd: process.cwd(),
      envFile: options.envFile,
    })

    const resolved = resolveFlashShareOptions({
      config: loaded.config,
      cli: {
        ...options,
        root: path,
      },
    })

    const runtimeConsole = createRuntimeConsole()
    const runtime = await startShareRuntime({
      host: resolved.host,
      port: resolved.port,
      root: resolved.root,
      token: resolved.token,
      write: resolved.write,
      showHidden: resolved.showHidden,
      tunnel: resolved.tunnel,
      mode: resolved.mode,
      subdomain: resolved.subdomain,
      zone: resolved.zone,
      cloudflaredPath: resolved.cloudflaredPath,
      onLog: runtimeConsole.writeLog,
    })

    await writeBanner(runtime.localUrl, runtime.publicUrl, resolved)

    if (options.open && runtime.publicUrl) {
      openBrowser(runtime.publicUrl)
    }

    await runtimeConsole.run(runtime)
  }

  cli.help()
  cli.version(FLASH_SHARE_CLI_VERSION)
  cli.parse(argv)
  await actionPromise
}

function writeBanner(localUrl: string, publicUrl: string | undefined, resolved: { root: string, write: boolean, token?: string }): Promise<void> {
  const lines = [
    `Share     ${resolved.root}`,
    `Local     ${localUrl}`,
  ]

  if (publicUrl) {
    lines.push(`Public    ${publicUrl}`)
  }
  if (resolved.token) {
    lines.push(`Token     required`)
  }
  if (resolved.write) {
    lines.push('Upload    recipients may write back into this share')
  }

  process.stdout.write(`${lines.join('\n')}\n`)

  if (!publicUrl || !process.stdout.isTTY) {
    return Promise.resolve()
  }

  return QRCode.toString(publicUrl, { type: 'terminal', small: true })
    .then((qr) => {
      process.stdout.write(`\n${qr}\n`)
    })
    .catch(() => {
      // A missing QR code must never stop the share.
    })
}

function openBrowser(url: string): void {
  const [command, args] = process.platform === 'win32'
    ? [
        'explorer.exe',
        [url],
      ] as [string, string[]]
    : process.platform === 'darwin'
      ? [
          'open',
          [url],
        ] as [string, string[]]
      : [
          'xdg-open',
          [url],
        ] as [string, string[]]
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', () => {})
    child.unref()
  }
  catch {
    // Opening a browser is a convenience, never a requirement.
  }
}
