import type { ShareUploadResult } from '@flash-share/types'
import type { ZipEntryInput } from '@flash-share/utils/node'
import type { Stats } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { FileSystemOptions } from './files'
import { randomUUID } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { copyFile, link, lstat, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import {
  createZipStream,
  joinRelative,
  resolveWithinRoot,
} from '@flash-share/utils/node'
import busboy from 'busboy'
import { ShareApiException, toShareApiError } from './errors'
import { resolveShareEntry, UPLOAD_STAGING_NAME, UPLOAD_STAGING_PREFIX, walkShareEntries } from './files'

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
  stats: Stats
  disposition: 'inline' | 'attachment'
}): Promise<void> {
  const { request, response, absolutePath, name, mimeType, stats } = options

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

/** Collect archive entries relative to the selected directory. */
export async function collectArchiveEntries(
  options: FileSystemOptions & { path: string },
): Promise<ZipEntryInput[]> {
  const entries: ZipEntryInput[] = []
  let prefix: string | undefined

  for await (const { absolutePath, entry, stats } of walkShareEntries(options)) {
    const directory = stats.isDirectory()
    let name = entry.name
    if (prefix === undefined) {
      prefix = entry.path
        ? `${entry.path}/`
        : ''
      if (directory) {
        continue
      }
    }
    else {
      name = entry.path.slice(prefix.length)
    }

    entries.push({
      name,
      source: absolutePath,
      size: entry.size,
      directory,
      mtime: stats.mtime,
    })
  }

  return entries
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
  if (!cleaned || cleaned === '.' || cleaned === '..'
    || UPLOAD_STAGING_NAME.test(cleaned)) {
    throw new ShareApiException('bad_request', 'The upload has an invalid file name')
  }
  return cleaned
}

interface PendingUpload {
  temporaryPath: string
  name: string
  size: number
}

async function writeUploadPart(
  stream: Readable & { truncated?: boolean },
  filename: string,
  temporaryPath: string,
): Promise<PendingUpload> {
  const target = createWriteStream(temporaryPath, { flags: 'wx' })
  await pipeline(stream, target)

  if (stream.truncated) {
    throw new ShareApiException('too_large', `"${filename}" exceeds the upload size limit`)
  }

  return {
    temporaryPath,
    name: sanitizeFileName(filename),
    size: target.bytesWritten,
  }
}

async function publishUpload(upload: PendingUpload, destination: string): Promise<void> {
  try {
    await link(upload.temporaryPath, destination).catch(async (error: NodeJS.ErrnoException) => {
      // Some filesystems don't support hard links. Keep the no-overwrite guarantee there.
      const unsupported = [
        'ENOSYS',
        'ENOTSUP',
        'EOPNOTSUPP',
        'EPERM',
        'EXDEV',
      ]
      if (!error.code || !unsupported.includes(error.code)) {
        throw error
      }
      await copyFile(upload.temporaryPath, destination, constants.COPYFILE_EXCL)
    })
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ShareApiException('conflict', `"${upload.name}" already exists in the share`)
    }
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
  root: string
  targetPath: string
  maxBytes: number
}): Promise<ShareUploadResult[]> {
  const { request, root, targetPath, maxBytes } = options
  const contentType = request.headers['content-type'] ?? ''

  if (!contentType.startsWith('multipart/form-data')) {
    throw new ShareApiException('unsupported', 'Uploads must use multipart/form-data')
  }

  const { absolutePath: targetDirectory, entry, stats } = await resolveShareEntry(root, targetPath)
  if (!stats.isDirectory()) {
    throw new ShareApiException('not_a_directory', 'Uploads must target a directory')
  }

  let parser: ReturnType<typeof busboy>
  try {
    parser = busboy({
      headers: request.headers,
      // Browsers send UTF-8 filenames in multipart headers without a charset.
      defParamCharset: 'utf8',
      limits: { files: 64, fileSize: maxBytes + 1 },
    })
  }
  catch {
    throw new ShareApiException('bad_request', 'Invalid multipart upload')
  }

  const staging = join(targetDirectory, `${UPLOAD_STAGING_PREFIX}${randomUUID()}`)
  await mkdir(staging, { mode: 0o700 })

  const writes: Promise<PendingUpload>[] = []
  const published: { path: string, identity: string }[] = []
  const onRequestError = (error: Error): void => {
    parser.destroy(toShareApiError(error))
  }
  const onRequestClose = (): void => {
    if (!request.complete) {
      parser.destroy(new ShareApiException('bad_request', 'The upload was interrupted'))
    }
  }

  parser.on('file', (_name, stream, info) => {
    const write = writeUploadPart(stream, info.filename ?? '', join(staging, String(writes.length)))
    writes.push(write)
    void write.catch(onRequestError)
  })
  parser.on('filesLimit', () => {
    parser.destroy(new ShareApiException('too_large', 'At most 64 files can be uploaded at a time'))
  })
  request.on('error', onRequestError)
  request.on('close', onRequestClose)

  try {
    const parsed = finished(parser, { cleanup: true })
    request.pipe(parser)
    if (request.destroyed) {
      onRequestClose()
    }
    try {
      await parsed
    }
    catch (error) {
      if (error instanceof ShareApiException) {
        throw error
      }
      throw new ShareApiException('bad_request', 'Invalid multipart upload')
    }

    const uploads = await Promise.all(writes)
    const results: ShareUploadResult[] = []
    for (const upload of uploads) {
      const destination = resolveWithinRoot(targetDirectory, upload.name)
      await publishUpload(upload, destination)
      published.push({
        path: destination,
        identity: await publishedIdentity(destination),
      })
      results.push({
        path: joinRelative(entry.path, upload.name),
        name: upload.name,
        size: upload.size,
      })
    }
    return results
  }
  catch (error) {
    await Promise.allSettled(published.map(async ({ path, identity }) => {
      if (await publishedIdentity(path) === identity) {
        await rm(path)
      }
    }))
    throw error
  }
  finally {
    request.off('error', onRequestError)
    request.off('close', onRequestClose)
    request.unpipe(parser)
    if (!request.destroyed) {
      request.resume()
    }
    await Promise.allSettled(writes)
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

async function publishedIdentity(path: string): Promise<string> {
  const { dev, ino } = await lstat(path, { bigint: true })
  return `${dev}:${ino}`
}
