import type { ShareContentPayload, ShareDirectoryListing, ShareFileInfo, ShareSearchResult, ShareSessionInfo } from '@flash-share/types'
import type { ShareServer } from '../src/index'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startShareServer } from '../src/index'
import { collectArchiveEntries } from '../src/transfer'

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

  it('searches nested names case insensitively and skips hidden directories', async () => {
    const notes = await fetch(`${base}/api/v1/search?q=%20NOTES%20`).then(response => response.json()) as ShareSearchResult
    expect(notes.entries.map(entry => entry.path)).toEqual(['docs/notes.txt'])
    expect(notes.truncated).toBe(false)

    const hidden = await fetch(`${base}/api/v1/search?q=secret`).then(response => response.json()) as ShareSearchResult
    expect(hidden.entries).toEqual([])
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

  it('puts selected directory contents at the root of the archive', async () => {
    const response = await fetch(`${base}/api/v1/archive?path=docs`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain('docs.zip')

    const buffer = Buffer.from(await response.arrayBuffer())
    expect(buffer.readUInt32LE(0)).toBe(0x04034B50)
    const nameLength = buffer.readUInt16LE(26)
    expect(buffer.toString('utf8', 30, 30 + nameLength)).toBe('notes.txt')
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

describe('share traversal', () => {
  it('includes internal directory aliases without following cycles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'flash-share-archive-'))
    try {
      const docs = join(root, 'docs')
      await mkdir(docs)
      await writeFile(join(docs, 'notes.txt'), 'notes')
      await symlink(docs, join(root, 'alias'), 'junction')
      await symlink(root, join(docs, 'parent'), 'junction')

      const entries = await collectArchiveEntries({ root, path: '', showHidden: false })
      expect(entries.map(entry => entry.name).sort())
        .toEqual([
          'alias',
          'alias/notes.txt',
          'docs',
          'docs/notes.txt',
        ])
    }
    finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('uses the real name and size when serving a single file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'flash-share-file-'))
    const root = join(directory, 'example.md')
    const text = '# Example'
    await writeFile(root, text)
    const server = await startShareServer({ root })

    try {
      const base = server.localUrl
      const session = await fetch(`${base}/api/v1/session`).then(response => response.json()) as ShareSessionInfo
      expect(session.singleFile).toBe(true)
      expect(session.totals).toEqual({
        files: 1,
        directories: 0,
        size: text.length,
        truncated: false,
      })

      const file = await fetch(`${base}/api/v1/file`).then(response => response.json()) as ShareFileInfo
      expect(file.entry).toMatchObject({
        name: 'example.md',
        path: '',
        mimeType: 'text/markdown',
        previewKind: 'markdown',
      })

      const preview = await fetch(`${base}/api/v1/content`).then(response => response.json()) as ShareContentPayload
      expect(preview.entry).toEqual(file.entry)
      expect(preview.content).toBe(text)

      const search = await fetch(`${base}/api/v1/search?q=example`).then(response => response.json()) as ShareSearchResult
      expect(search.entries).toEqual([file.entry])

      const download = await fetch(`${base}/api/v1/download`)
      expect(download.headers.get('content-disposition')).toContain('example.md')
      expect(download.headers.get('content-type')).toBe('text/markdown')
      expect(await download.text()).toBe(text)
    }
    finally {
      await server.close()
      await rm(directory, { recursive: true, force: true })
    }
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

  it('publishes one of two simultaneous uploads with the same name', async () => {
    const send = async (content: string) => {
      const body = new FormData()
      body.append('files', new Blob([content]), 'same.txt')
      const response = await fetch(`${base}/api/v1/upload`, {
        method: 'POST',
        headers: { 'x-flash-share-token': 'let-me-in' },
        body,
      })
      await response.text()
      return { status: response.status, content }
    }

    const outcomes = await Promise.all([
      send('first'),
      send('second'),
    ])
    expect(outcomes.map(outcome => outcome.status).sort()).toEqual([200, 409])
    expect(await readFile(join(root, 'same.txt'), 'utf8')).toBe(outcomes.find(outcome => outcome.status === 200)?.content)
    expect((await readdir(root)).some(name => name.startsWith('.flash-share-upload-'))).toBe(false)
  })

  it('rolls back files from a batch that encounters a conflict', async () => {
    const body = new FormData()
    body.append('files', new Blob(['new content']), 'batch-first.txt')
    body.append('files', new Blob(['conflicting content']), 'file.txt')
    const response = await fetch(`${base}/api/v1/upload`, {
      method: 'POST',
      headers: { 'x-flash-share-token': 'let-me-in' },
      body,
    })

    expect(response.status).toBe(409)
    expect(await readFile(join(root, 'file.txt'), 'utf8')).toBe('protected')
    const names = await readdir(root)
    expect(names).not.toContain('batch-first.txt')
    expect(names.some(name => name.startsWith('.flash-share-upload-'))).toBe(false)
  })

  it('cleans up staged parts when a multipart body is incomplete', async () => {
    const body = [
      '--incoming',
      'Content-Disposition: form-data; name="files"; filename="staged.txt"',
      '',
      'staged contents',
      '--incoming',
      'Content-Disposition: form-data; name="files"; filename="incomplete.txt"',
      '',
      'incomplete contents',
    ].join('\r\n')
    const response = await fetch(`${base}/api/v1/upload`, {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=incoming',
        'x-flash-share-token': 'let-me-in',
      },
      body,
    })

    expect(response.status).toBe(400)
    const names = await readdir(root)
    expect(names).not.toContain('staged.txt')
    expect(names).not.toContain('incomplete.txt')
    expect(names.some(name => name.startsWith('.flash-share-upload-'))).toBe(false)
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
