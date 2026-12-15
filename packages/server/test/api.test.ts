import type { ShareDirectoryListing, ShareSessionInfo } from '@flash-share/types'
import type { ShareServer } from '../src/index'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startShareServer } from '../src/index'

describe('share server API', () => {
  let server: ShareServer
  let root: string
  let base: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'flash-share-server-'))
    await mkdir(join(root, 'docs'), { recursive: true })
    await mkdir(join(root, '.hidden'), { recursive: true })
    await writeFile(join(root, 'readme.md'), '# Title\n\nHello **world**\n')
    await writeFile(join(root, 'docs', 'notes.txt'), 'plain text content')
    await writeFile(join(root, '.hidden', 'secret.txt'), 'hidden')
    await writeFile(join(root, 'big.bin'), Buffer.alloc(4096, 7))

    server = await startShareServer({
      host: '127.0.0.1',
      port: 0,
      root,
      name: 'Test Share',
    })
    base = server.localUrl
  })

  afterAll(async () => {
    await server.close()
    await rm(root, { recursive: true, force: true })
  })

  it('reports the session', async () => {
    const response = await fetch(`${base}/api/v1/session`)
    expect(response.status).toBe(200)

    const session = await response.json() as ShareSessionInfo
    expect(session.name).toBe('Test Share')
    expect(session.rootName).toBe(root.split(/[\\/]/).pop())
    expect(session.singleFile).toBe(false)
    expect(session.writeEnabled).toBe(false)
    expect(session.authRequired).toBe(false)
    expect(session.totals.files).toBe(3)
  })

  it('lists a directory and hides dotfiles', async () => {
    const response = await fetch(`${base}/api/v1/tree?path=`)
    expect(response.status).toBe(200)

    const listing = await response.json() as ShareDirectoryListing
    const names = listing.entries.map(entry => entry.name)
    expect(names).toContain('docs')
    expect(names).toContain('readme.md')
    expect(names).not.toContain('.hidden')

    const folder = listing.entries.find(entry => entry.name === 'docs')
    expect(folder?.type).toBe('directory')
  })

  it('reads text content', async () => {
    const response = await fetch(`${base}/api/v1/content?path=readme.md`)
    expect(response.status).toBe(200)

    const payload = await response.json() as { content: string, truncated: boolean }
    expect(payload.content).toContain('# Title')
    expect(payload.truncated).toBe(false)
  })

  it('downloads a file with a content disposition', async () => {
    const response = await fetch(`${base}/api/v1/download?path=docs%2Fnotes.txt`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain('attachment')
    expect(response.headers.get('content-disposition')).toContain('notes.txt')
    expect(await response.text()).toBe('plain text content')
  })

  it('supports range requests', async () => {
    const response = await fetch(`${base}/api/v1/download?path=big.bin`, {
      headers: { range: 'bytes=0-99' },
    })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 0-99/4096')
    expect((await response.arrayBuffer()).byteLength).toBe(100)
  })

  it('refuses to serve files outside the share root', async () => {
    const response = await fetch(`${base}/api/v1/tree?path=..%2F..%2Fetc`)
    expect(response.status).toBe(403)
  })

  it('reports a missing path', async () => {
    const response = await fetch(`${base}/api/v1/file?path=missing.txt`)
    expect(response.status).toBe(404)
  })

  it('produces a downloadable archive', async () => {
    const response = await fetch(`${base}/api/v1/archive?path=`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/zip')

    const buffer = Buffer.from(await response.arrayBuffer())
    expect(buffer.readUInt32LE(0)).toBe(0x04034B50)
  })

  it('serves the web client fallback', async () => {
    const response = await fetch(`${base}/`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
  })

  it('answers the health check', async () => {
    const response = await fetch(`${base}/healthz`)
    expect(response.status).toBe(200)
  })
})

describe('share server with a token', () => {
  let server: ShareServer
  let root: string
  let base: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'flash-share-token-'))
    await writeFile(join(root, 'file.txt'), 'protected')

    server = await startShareServer({
      host: '127.0.0.1',
      port: 0,
      root,
      token: 'let-me-in',
      write: true,
    })
    base = server.localUrl
  })

  afterAll(async () => {
    await server.close()
    await rm(root, { recursive: true, force: true })
  })

  it('rejects requests without a token', async () => {
    const response = await fetch(`${base}/api/v1/session`)
    expect(response.status).toBe(401)
  })

  it('rejects requests with a wrong token', async () => {
    const response = await fetch(`${base}/api/v1/session`, {
      headers: { 'x-flash-share-token': 'nope' },
    })
    expect(response.status).toBe(401)
  })

  it('accepts the token in a header', async () => {
    const response = await fetch(`${base}/api/v1/session`, {
      headers: { 'x-flash-share-token': 'let-me-in' },
    })
    expect(response.status).toBe(200)

    const session = await response.json() as ShareSessionInfo
    expect(session.authRequired).toBe(true)
    expect(session.writeEnabled).toBe(true)
  })

  it('accepts the token in the query string', async () => {
    const response = await fetch(`${base}/api/v1/download?path=file.txt&token=let-me-in`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('protected')
  })

  it('uploads a file into the share', async () => {
    const form = new FormData()
    form.append('files', new Blob(['uploaded content']), 'uploaded.txt')

    const response = await fetch(`${base}/api/v1/upload?path=`, {
      method: 'POST',
      headers: { 'x-flash-share-token': 'let-me-in' },
      body: form,
    })
    expect(response.status).toBe(200)

    const payload = await response.json() as { uploaded: { name: string }[] }
    expect(payload.uploaded[0]?.name).toBe('uploaded.txt')

    const stats = await stat(join(root, 'uploaded.txt'))
    expect(stats.size).toBeGreaterThan(0)
  })

  it('refuses to overwrite an existing file', async () => {
    const form = new FormData()
    form.append('files', new Blob(['other content']), 'uploaded.txt')

    const response = await fetch(`${base}/api/v1/upload?path=`, {
      method: 'POST',
      headers: { 'x-flash-share-token': 'let-me-in' },
      body: form,
    })
    expect(response.status).toBe(409)
  })
})

describe('share server without write access', () => {
  it('rejects uploads', async () => {
    const root = await mkdtemp(join(tmpdir(), 'flash-share-readonly-'))
    const server = await startShareServer({ host: '127.0.0.1', port: 0, root })

    try {
      const form = new FormData()
      form.append('files', new Blob(['content']), 'file.txt')

      const response = await fetch(`${server.localUrl}/api/v1/upload`, {
        method: 'POST',
        body: form,
      })
      expect(response.status).toBe(403)
    }
    finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
