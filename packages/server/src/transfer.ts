import type { ShareUploadResult } from '@flash-share/types'
import type { ZipEntryInput } from '@flash-share/utils/node'
import type { Buffer } from 'node:buffer'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { FileSystemOptions } from './files'
import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import {
  createZipStream,
  isHiddenName,
  joinRelative,
  resolveRealPathWithinRoot,
} from '@flash-share/utils/node'
import busboy from 'busboy'
import { ShareApiException, toShareApiError } from './errors'

function encodeFileName(name: string): string {
  const fallback = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_')
  return `filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

/** Parse a single byte range header. */
export function parseRange(header: string | undefined, size: number): { start: number, end: number } | undefined {
  if (!header) {
    return undefined
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) {
    return undefined
  }

  const rawStart = match[1] ?? ''
  const rawEnd = match[2] ?? ''

  if (!rawStart && !rawEnd) {
    return undefined
  }

  let start: number
  let end: number

  if (!rawStart) {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return undefined
    }
    start = Math.max(0, size - suffix)
    end = size - 1
  }
  else {
    start = Number(rawStart)
    end = rawEnd
      ? Number(rawEnd)
      : size - 1
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return undefined
  }

  return { start, end }
}

/** Pipe a readable stream into the response and resolve once it is flushed. */
function pipeStream(stream: Readable, response: ServerResponse): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const finish = (): void => resolvePromise()

    stream.on('error', (error) => {
      response.destroy(error)
      reject(error)
    })
    response.on('finish', finish)
    response.on('close', () => {
      stream.destroy()
      finish()
    })
    stream.pipe(response)
  })
}

/**
 * Stream a file to the client.
 *
 * Supports range requests so browsers can seek inside videos and large files.
 */
export async function streamFile(options: {
  request: IncomingMessage
  response: ServerResponse
  absolutePath: string
  name: string
  mimeType: string
  size: number
  disposition: 'inline' | 'attachment'
}): Promise<void> {
  const { request, response, absolutePath, name, mimeType } = options
  const stats = await stat(absolutePath).catch(() => undefined)
  if (!stats) {
    throw new ShareApiException('not_found', 'The requested file no longer exists')
  }

  const total = stats.size
  const modified = stats.mtime.toUTCString()
  const etag = `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`

  response.setHeader('content-type', mimeType)
  response.setHeader('accept-ranges', 'bytes')
  response.setHeader('last-modified', modified)
  response.setHeader('etag', etag)
  response.setHeader('content-disposition', `${options.disposition}; ${encodeFileName(name)}`)

  if (request.headers['if-none-match'] === etag) {
    response.statusCode = 304
    response.end()
    return
  }

  const range = parseRange(request.headers.range, total)
  if (range && (range.start >= total || range.start > range.end)) {
    response.statusCode = 416
    response.setHeader('content-range', `bytes */${total}`)
    response.end()
    return
  }

  if (range) {
    const end = Math.min(range.end, total - 1)
    response.statusCode = 206
    response.setHeader('content-range', `bytes ${range.start}-${end}/${total}`)
    response.setHeader('content-length', String(end - range.start + 1))
    if (request.method === 'HEAD') {
      response.end()
      return
    }
    await pipeStream(createReadStream(absolutePath, { start: range.start, end }), response)
    return
  }

  response.statusCode = 200
  response.setHeader('content-length', String(total))
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  await pipeStream(createReadStream(absolutePath), response)
}

/** Collect every file below a directory so it can be zipped. */
export async function collectArchiveEntries(
  options: FileSystemOptions & { path: string },
): Promise<ZipEntryInput[]> {
  const absolute = await resolveRealPathWithinRoot(options.root, options.path)
  const stats = await stat(absolute).catch(() => undefined)
  if (!stats) {
    throw new ShareApiException('not_found', `Not found: ${options.path}`)
  }

  const baseName = basename(absolute)
  const entries: ZipEntryInput[] = []

  if (stats.isFile()) {
    entries.push({
      name: baseName,
      source: absolute,
      size: stats.size,
      mtime: stats.mtime,
    })
    return entries
  }

  const directories: ZipEntryInput[] = []
  const queue: { relative: string, absolute: string }[] = [
    { relative: '', absolute },
  ]

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) {
      break
    }

    const dirents = await readdir(current.absolute, { withFileTypes: true }).catch(() => [])
    for (const dirent of dirents) {
      if (!options.showHidden && isHiddenName(dirent.name)) {
        continue
      }
      const relativePath = joinRelative(current.relative, dirent.name)
      const absolutePath = join(current.absolute, dirent.name)
      const childStats = await stat(absolutePath).catch(() => undefined)
      if (!childStats) {
        continue
      }

      if (childStats.isDirectory()) {
        directories.push({
          name: `${baseName}/${relativePath}`,
          source: absolutePath,
          size: 0,
          directory: true,
          mtime: childStats.mtime,
        })
        queue.push({ relative: relativePath, absolute: absolutePath })
        continue
      }

      entries.push({
        name: `${baseName}/${relativePath}`,
        source: absolutePath,
        size: childStats.size,
        mtime: childStats.mtime,
      })
    }
  }

  return [
    {
      name: `${baseName}/`,
      source: absolute,
      size: 0,
      directory: true,
      mtime: stats.mtime,
    },
    ...directories,
    ...entries,
  ]
}

/** Stream a ZIP archive of a directory or a single file. */
export async function streamArchive(options: {
  request: IncomingMessage
  response: ServerResponse
  entries: ZipEntryInput[]
  name: string
}): Promise<void> {
  const { request, response, entries, name } = options
  const filename = name.endsWith('.zip')
    ? name
    : `${name}.zip`

  response.statusCode = 200
  response.setHeader('content-type', 'application/zip')
  response.setHeader('content-disposition', `attachment; ${encodeFileName(filename)}`)
  response.setHeader('cache-control', 'no-store')

  if (request.method === 'HEAD') {
    response.end()
    return
  }

  await pipeStream(Readable.from(createZipStream(entries)), response)
}

function sanitizeFileName(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? ''
  const cleaned = Array.from(base)
    .map(char => /[<>:"/\\|?*]/.test(char)
      ? '_'
      : char)
    .filter(char => (char.codePointAt(0) ?? 0) >= 32)
    .join('')
    .trim()
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new ShareApiException('bad_request', 'The upload has an invalid file name')
  }
  return cleaned
}

interface PendingUpload {
  temporaryPath: string
  name: string
  size: number
}

/**
 * Write one uploaded part into a temporary file.
 *
 * The part is staged on disk so the final destination can be validated after
 * the whole multipart body has been parsed.
 */
async function writeUploadPart(
  stream: Readable,
  filename: string,
  uploads: PendingUpload[],
): Promise<void> {
  const temporaryPath = join(tmpdir(), `flash-share-${randomUUID()}.part`)
  const target = createWriteStream(temporaryPath)
  let size = 0
  let truncated = false

  try {
    await new Promise<void>((resolvePromise, reject) => {
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length
      })
      stream.on('limit', () => {
        truncated = true
      })
      stream.on('error', reject)
      target.on('error', reject)
      target.on('finish', () => resolvePromise())
      stream.pipe(target)
    })

    if (truncated) {
      throw new ShareApiException('too_large', `"${filename}" exceeds the upload size limit`)
    }

    uploads.push({
      temporaryPath,
      name: sanitizeFileName(filename),
      size,
    })
  }
  catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Receive files uploaded into the share root.
 *
 * Parts are streamed into temporary files so the final destination can be
 * decided after the whole multipart body has been parsed.
 */
export async function handleUpload(options: {
  request: IncomingMessage
  response: ServerResponse
  root: string
  showHidden: boolean
  targetPath: string
  maxBytes: number
}): Promise<ShareUploadResult[]> {
  const { request, root, targetPath, maxBytes } = options
  const contentType = request.headers['content-type'] ?? ''

  if (!contentType.startsWith('multipart/form-data')) {
    throw new ShareApiException('unsupported', 'Uploads must use multipart/form-data')
  }

  const targetDirectory = await resolveRealPathWithinRoot(root, targetPath)
  const targetStats = await stat(targetDirectory).catch(() => undefined)
  if (!targetStats) {
    throw new ShareApiException('not_found', `Not found: ${targetPath}`)
  }
  if (!targetStats.isDirectory()) {
    throw new ShareApiException('not_a_directory', 'Uploads must target a directory')
  }

  const uploads: PendingUpload[] = []
  const writes: Promise<void>[] = []

  await new Promise<void>((resolvePromise, reject) => {
    let settled = false
    const parser = busboy({
      headers: request.headers,
      limits: { files: 64, fileSize: maxBytes },
    })

    parser.on('file', (_name, stream, info) => {
      writes.push(writeUploadPart(stream, info.filename ?? '', uploads))
    })

    parser.on('error', (error) => {
      if (settled) {
        return
      }
      settled = true
      reject(toShareApiError(error))
    })
    parser.on('close', () => {
      if (settled) {
        return
      }
      settled = true
      resolvePromise()
    })
    request.on('error', (error) => {
      if (settled) {
        return
      }
      settled = true
      reject(toShareApiError(error))
    })

    request.pipe(parser)
  })

  // The parser finishes before the file streams are flushed, so every part is
  // awaited before the uploads are moved into the share.
  const settledWrites = await Promise.allSettled(writes)
  const failure = settledWrites.find(result => result.status === 'rejected')

  if (failure) {
    await Promise.all(uploads.map(upload => rm(upload.temporaryPath, { force: true }).catch(() => {})))
    throw toShareApiError((failure as PromiseRejectedResult).reason)
  }

  const results: ShareUploadResult[] = []
  for (const upload of uploads) {
    try {
      const destination = join(targetDirectory, upload.name)
      const existing = await stat(destination).catch(() => undefined)
      if (existing) {
        throw new ShareApiException('conflict', `"${upload.name}" already exists in the share`)
      }

      await rename(upload.temporaryPath, destination).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EXDEV') {
          throw error
        }
        await copyFile(upload.temporaryPath, destination)
      })

      results.push({
        path: joinRelative(targetPath, upload.name),
        name: upload.name,
        size: upload.size,
      })
    }
    finally {
      await rm(upload.temporaryPath, { force: true }).catch(() => {})
    }
  }

  return results
}
