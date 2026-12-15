# Flash Share

Share a local file or directory with anyone.

One command starts a local server, a Cloudflare Tunnel publishes it, and a
browser client lets recipients browse, preview and download it.

![Flash Share](https://img.shields.io/badge/node-%3E%3D22.14.0-8b7cff)
![license](https://img.shields.io/badge/license-MIT-8b7cff)

## Features

- **One command** — `flash-share ./docs`
- **Public link** — built on [`@flash-nexus/sdk`](https://github.com/flash-nexus/flash-nexus)
  and [`@flash-tunnel`](https://github.com/flash-nexus/flash-tunnel), supporting quick
  tunnels and named tunnels on your own domain
- **Polished interface** — Vue 3 + Vite single page app with breadcrumbs, a global
  search, and per-type file icons
- **Inline preview** — images, syntax highlighted code, Markdown, PDF, audio and video
- **Folder download** — the whole directory as a streamed ZIP, without buffering it in memory
- **Optional protection** — `--token` requires a passphrase before the share opens
- **Optional write back** — `--write` lets recipients upload files into the share
- **Safe by default** — path traversal and symlink escapes are blocked, only the share
  root is exposed

## Install

```bash
npm i -g flash-share
# or
pnpm add -g flash-share
```

Requires Node.js `>= 22.14.0`.

## Usage

```bash
flash-share                      # share the current directory
flash-share ~/Projects/docs      # share a directory
flash-share ./report.pdf         # share a single file
flash-share ./docs --no-tunnel   # local only, no public link
flash-share ./docs --token s3cret
flash-share ./docs --write
```

## Options

| Option | Description |
| --- | --- |
| `[path]` | File or directory to share, defaults to the current directory |
| `--port <port>` | Local server port, defaults to `4526` |
| `--host <host>` | Local server host, defaults to `127.0.0.1` |
| `--no-tunnel` | Start the local server only |
| `--mode <mode>` | Tunnel mode, `quick` (default) or `named` |
| `--subdomain <pattern>` | Named tunnel subdomain template |
| `--zone <zone>` | Cloudflare DNS zone for named tunnels |
| `--token <token>` | Require this token to open the share |
| `--write` | Allow recipients to upload into the share |
| `--show-hidden` | Include dotfiles in listings |
| `--open` | Open the share in the default browser |
| `--env-file <path>` | Load environment variables from a file |

## Using your own domain

`flash-share` reuses the same Cloudflare layer as flash-debug, so the
**credential variables are identical**:

```bash
CLOUDFLARE_API_TOKEN=xxx
CLOUDFLARE_ACCOUNT_ID=xxx
CLOUDFLARE_ZONE_ID=xxx
FLASH_SHARE_MODE=named
FLASH_SHARE_ZONE=example.com
FLASH_SHARE_SUBDOMAIN=fs-{rand:4}
```

The last three variables are application specific and use the `FLASH_SHARE_*`
prefix. When flash-debug and flash-share share one `.env`, use the
`FLASH_NEXUS_*` names instead — both tools read them.

## Configuration

Create `flash-share.config.ts` in your project:

```ts
import { defineConfig } from 'flash-share/config'

export default defineConfig({
  server: { host: '127.0.0.1', port: 4526 },
  tunnel: { mode: 'named', zone: 'example.com', subdomain: 'share-{rand:4}' },
  share: {
    root: './public',
    write: false,
    token: '',
    showHidden: false,
  },
})
```

Precedence: **CLI > environment > config file > defaults**.

## Package layout

```text
packages/
├── flash-share/   # public entry: bin + config export
├── cli/            # @flash-share/cli
├── core/           # @flash-share/core     runtime + tunnel
├── server/         # @flash-share/server   HTTP API and static assets
├── web/            # @flash-share/web      Vue 3 client
├── types/          # @flash-share/types    protocol types
├── config/         # @flash-share/config   c12 loading and validation
└── utils/          # @flash-share/utils    path safety, mime, zip
```

See [`ai-docs/design-docs`](./ai-docs/design-docs) for the detailed design.

## Development

```bash
pnpm install
pnpm dev          # API server and Vite client together
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

## Release

```bash
pnpm release      # bumpp -r
```

## License

[MIT](./LICENSE)
