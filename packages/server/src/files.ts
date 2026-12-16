import type {
  ShareContentPayload,
  ShareDirectoryListing,
  ShareEntry,
  ShareFileInfo,
  ShareSearchResult,
  ShareTotals,
} from '@flash-share/types'
import type { Stats } from 'node:fs'
import { Buffer } from 'node:buffer'
import { open, readdir, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { extensionOf, mimeTypeFor, previewKindFor } from '@flash-share/utils'
import {
  createRealPathResolver,
  isHiddenName,
  joinRelative,
  normalizeRelativePath,
} from '@flash-share/utils/node'
import { ShareApiException } from './errors'

export interface FileSystemOptions {
  root: string
  showHidden: boolean
}

export const UPLOAD_STAGING_PREFIX = '.flash-share-upload-'
export const UPLOAD_STAGING_NAME = /^\.flash-share-upload-[\da-f-]{36}$/i

interface ResolvedEntry {
  absolutePath: string
  entry: ShareEntry
  stats: Stats
}

function compareEntries(left: ShareEntry, right: ShareEntry): number {
  if (left.type === 'directory' && right.type !== 'directory') {
    return -1
  }
  if (left.type !== 'directory' && right.type === 'directory') {
    return 1
  }
  return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' })
}

async function resolveEntry(
  resolvePath: (path: string) => Promise<string>,
  path: string,
  rootName: string,
): Promise<ResolvedEntry> {
  const absolutePath = await resolvePath(path)
  if (absolutePath.split(/[/\\]/).some(segment => UPLOAD_STAGING_NAME.test(segment))) {
    throw new ShareApiException('not_found', 'The requested path does not exist')
  }
  const stats = await stat(absolutePath)
  if (!stats.isFile() && !stats.isDirectory()) {
    throw new ShareApiException('unsupported', 'Only regular files and directories can be shared')
  }

  const name = path
    ? basename(path)
    : rootName
  const mimeType = mimeTypeFor(name)

  return {
    absolutePath,
    stats,
    entry: {
      name,
      path,
      type: stats.isDirectory()
        ? 'directory'
        : 'file',
      size: stats.isDirectory()
        ? 0
        : stats.size,
      modifiedAt: stats.mtime.toISOString(),
      mimeType,
      extension: extensionOf(name),
      previewKind: stats.isDirectory()
        ? 'none'
        : previewKindFor(name, mimeType),
    },
  }
}

export async function resolveShareEntry(root: string, path: string): Promise<ResolvedEntry> {
  const resolvePath = await createRealPathResolver(root)
  return resolveEntry(resolvePath, normalizeRelativePath(path), basename(root))
}

async function* directoryEntries(
  resolvePath: (path: string) => Promise<string>,
  directory: ResolvedEntry,
  showHidden: boolean,
  signal?: AbortSignal,
): AsyncGenerator<ResolvedEntry> {
  const names = await readdir(directory.absolutePath)
  for (const name of names) {
    signal?.throwIfAborted()
    if (name.includes('\\') || UPLOAD_STAGING_NAME.test(name) || (!showHidden && isHiddenName(name))) {
      continue
    }
    const child = await resolveEntry(resolvePath, joinRelative(directory.entry.path, name), '')
      .catch(() => undefined)
    if (child) {
      yield child
    }
  }
}

/** List the entries of a directory inside the share root. */
export async function listDirectory(
  options: FileSystemOptions & { path: string },
): Promise<ShareDirectoryListing> {
  const resolvePath = await createRealPathResolver(options.root)
  const path = normalizeRelativePath(options.path)
  const directory = await resolveEntry(resolvePath, path, basename(options.root))
  if (!directory.stats.isDirectory()) {
    throw new ShareApiException('not_a_directory', `Not a directory: ${options.path}`)
  }

  const entries: ShareEntry[] = []
  for await (const { entry } of directoryEntries(resolvePath, directory, options.showHidden)) {
    entries.push(entry)
  }

  entries.sort(compareEntries)

  return {
    path,
    parent: path
      ? path.split('/').slice(0, -1).join('/')
      : null,
    entries,
  }
}

export function describePath({ entry, stats }: ResolvedEntry): ShareFileInfo {
  return {
    entry,
    downloadable: stats.isFile(),
    previewable: stats.isFile() && entry.previewKind !== 'none',
  }
}

/** Walk a share without descending into a directory already on the current path. */
export async function* walkShareEntries(
  options: FileSystemOptions & { path?: string, signal?: AbortSignal },
): AsyncGenerator<ResolvedEntry> {
  options.signal?.throwIfAborted()
  const resolvePath = await createRealPathResolver(options.root)
  const start = await resolveEntry(resolvePath, normalizeRelativePath(options.path ?? ''), basename(options.root))
  yield start
  if (!start.stats.isDirectory()) {
    return
  }

  const queue = [
    {
      directory: start,
      ancestors: new Set([start.absolutePath]),
    },
  ]
  for (const { directory, ancestors } of queue) {
    options.signal?.throwIfAborted()
    try {
      for await (const child of directoryEntries(resolvePath, directory, options.showHidden, options.signal)) {
        if (ancestors.has(child.absolutePath)) {
          continue
        }
        if (child.stats.isDirectory()) {
          queue.push({
            directory: child,
            ancestors: new Set([...ancestors, child.absolutePath]),
          })
        }
        yield child
      }
    }
    catch (error) {
      // Descendants may disappear or become unreadable as a share is used.
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'EACCES' && code !== 'EPERM') {
        throw error
      }
    }
  }
}

export async function searchShare(
  options: FileSystemOptions & { query: string, signal: AbortSignal },
): Promise<ShareSearchResult> {
  const needle = options.query.trim().toLowerCase()
  const entries: ShareEntry[] = []
  let visited = 0
  let truncated = false
  if (!needle) {
    return { entries, truncated }
  }

  for await (const { entry, stats } of walkShareEntries(options)) {
    if (!entry.path && stats.isDirectory()) {
      continue
    }
    visited += 1
    if (visited > 4_000) {
      truncated = true
      break
    }
    if (entry.name.toLowerCase().includes(needle)) {
      entries.push(entry)
    }
  }

  entries.sort(compareEntries)
  return { entries, truncated }
}

function detectLineEnding(text: string): 'lf' | 'crlf' | 'mixed' | 'none' {
  let crlf = 0
  let lf = 0

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\r') {
      if (text[index + 1] === '\n') {
        crlf += 1
        index += 1
      }
      else {
        lf += 1
      }
    }
    else if (text[index] === '\n') {
      lf += 1
    }
  }

  if (crlf && lf) {
    return 'mixed'
  }
  if (crlf) {
    return 'crlf'
  }
  if (lf) {
    return 'lf'
  }
  return 'none'
}

/**
 * Read the beginning of a text file so the browser can preview it.
 *
 * Binary content is rejected instead of being returned as broken text.
 */
export async function readTextPreview(
  { absolutePath, entry }: ResolvedEntry,
  maxBytes: number,
): Promise<ShareContentPayload> {
  const handle = await open(absolutePath, 'r')
  let content: string
  let truncated: boolean

  try {
    const buffer = Buffer.alloc(maxBytes + 1)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    const slice = buffer.subarray(0, bytesRead)
    truncated = bytesRead > maxBytes
    content = slice.subarray(0, Math.min(bytesRead, maxBytes)).toString('utf8')
  }
  finally {
    await handle.close()
  }

  if (content.includes('\u0000')) {
    throw new ShareApiException('unsupported', 'Binary files cannot be previewed as text')
  }

  return {
    entry,
    content,
    truncated,
    lineEnding: detectLineEnding(content),
  }
}

/**
 * Count the files and bytes below the share root.
 *
 * The scan stops at a fixed budget so a huge tree cannot block the server.
 */
export async function scanTotals(
  options: FileSystemOptions & { maxEntries?: number },
): Promise<ShareTotals> {
  const maxEntries = options.maxEntries ?? 20_000
  let files = 0
  let directories = 0
  let size = 0
  let visited = 0
  let truncated = false

  for await (const { entry, stats } of walkShareEntries(options)) {
    if (!entry.path && stats.isDirectory()) {
      continue
    }
    visited += 1
    if (visited > maxEntries) {
      truncated = true
      break
    }
    if (stats.isDirectory()) {
      directories += 1
    }
    else {
      files += 1
      size += stats.size
    }
  }

  return { files, directories, size, truncated }
}
