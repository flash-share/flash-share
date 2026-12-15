import type {
  ShareContentPayload,
  ShareDirectoryListing,
  ShareEntry,
  ShareEntryType,
  ShareFileInfo,
  ShareTotals,
} from '@flash-share/types'
import { Buffer } from 'node:buffer'
import { open, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { extensionOf, mimeTypeFor, previewKindFor } from '@flash-share/utils'
import {
  isHiddenName,
  joinRelative,
  resolveRealPathWithinRoot,
} from '@flash-share/utils/node'
import { ShareApiException } from './errors'

export interface FileSystemOptions {
  root: string
  showHidden: boolean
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

/** Describe one file or directory as it is rendered in the browser. */
export async function describeEntry(
  absolutePath: string,
  relativePath: string,
  type: ShareEntryType,
): Promise<ShareEntry> {
  let size = 0
  let modifiedAt = new Date(0)
  let resolvedType = type

  try {
    const stats = await stat(absolutePath)
    size = stats.isDirectory()
      ? 0
      : stats.size
    modifiedAt = stats.mtime
    if (type === 'symlink') {
      resolvedType = stats.isDirectory()
        ? 'directory'
        : 'file'
    }
  }
  catch {
    // Broken links keep their mtime at the epoch and stay marked as symlinks.
  }

  const name = basename(relativePath)
  const extension = extensionOf(name)
  const mimeType = mimeTypeFor(name)

  return {
    name,
    path: relativePath,
    type: resolvedType,
    size,
    modifiedAt: modifiedAt.toISOString(),
    mimeType,
    extension,
    previewKind: resolvedType === 'directory'
      ? 'none'
      : previewKindFor(name, mimeType),
  }
}

/** List the entries of a directory inside the share root. */
export async function listDirectory(
  options: FileSystemOptions & { path: string },
): Promise<ShareDirectoryListing> {
  const absolute = await resolveRealPathWithinRoot(options.root, options.path)
  const stats = await stat(absolute).catch(() => undefined)
  if (!stats) {
    throw new ShareApiException('not_found', `Not found: ${options.path}`)
  }
  if (!stats.isDirectory()) {
    throw new ShareApiException('not_a_directory', `Not a directory: ${options.path}`)
  }

  const dirents = await readdir(absolute, { withFileTypes: true })
  const entries: ShareEntry[] = []
  for (const dirent of dirents) {
    if (!options.showHidden && isHiddenName(dirent.name)) {
      continue
    }
    const relativePath = joinRelative(options.path, dirent.name)
    const absolutePath = join(absolute, dirent.name)
    const type: ShareEntryType = dirent.isDirectory()
      ? 'directory'
      : dirent.isSymbolicLink()
        ? 'symlink'
        : 'file'
    entries.push(await describeEntry(absolutePath, relativePath, type))
  }

  entries.sort(compareEntries)

  return {
    path: options.path,
    parent: options.path
      ? options.path.split('/').slice(0, -1).join('/')
      : null,
    entries,
  }
}

/** Describe a single file or directory. */
export async function describePath(
  options: FileSystemOptions & { path: string },
): Promise<ShareFileInfo> {
  const absolute = await resolveRealPathWithinRoot(options.root, options.path)
  const stats = await stat(absolute).catch(() => undefined)
  if (!stats) {
    throw new ShareApiException('not_found', `Not found: ${options.path}`)
  }

  const type: ShareEntryType = stats.isDirectory()
    ? 'directory'
    : 'file'
  const entry = await describeEntry(absolute, options.path, type)

  return {
    entry,
    downloadable: type === 'file',
    previewable: type === 'file' && entry.previewKind !== 'none',
  }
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
  absolutePath: string,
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

  const entry = await describeEntry(absolutePath, basename(absolutePath), 'file')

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
  const queue: string[] = ['']
  let files = 0
  let directories = 0
  let size = 0
  let visited = 0
  let truncated = false

  while (queue.length > 0 && !truncated) {
    const current = queue.shift() ?? ''
    const absolute = await resolveRealPathWithinRoot(options.root, current).catch(() => undefined)
    if (!absolute) {
      continue
    }

    const dirents = await readdir(absolute, { withFileTypes: true }).catch(() => [])
    for (const dirent of dirents) {
      if (!options.showHidden && isHiddenName(dirent.name)) {
        continue
      }

      visited += 1
      if (visited > maxEntries) {
        truncated = true
        break
      }

      const relativePath = joinRelative(current, dirent.name)
      const absolutePath = join(absolute, dirent.name)

      if (dirent.isDirectory()) {
        directories += 1
        queue.push(relativePath)
        continue
      }

      const stats = await stat(absolutePath).catch(() => undefined)
      if (!stats) {
        continue
      }
      if (stats.isDirectory()) {
        directories += 1
        queue.push(relativePath)
      }
      else {
        files += 1
        size += stats.size
      }
    }
  }

  return { files, directories, size, truncated }
}
