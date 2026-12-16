import { realpath } from 'node:fs/promises'
import { basename, isAbsolute, posix, relative as relativePath, resolve, sep } from 'node:path'

/**
 * A path that cannot be mapped inside the share root.
 *
 * `code` mirrors the API error codes exposed by the server.
 */
export class SharePathError extends Error {
  readonly code: 'forbidden' | 'bad_request' | 'not_found'

  constructor(message: string, code: 'forbidden' | 'bad_request' | 'not_found' = 'forbidden') {
    super(message)
    this.name = 'SharePathError'
    this.code = code
  }
}

/**
 * Normalize a user supplied path into a POSIX-style relative path.
 *
 * The empty string represents the share root. Segments that try to climb above
 * the root are rejected instead of being silently clamped.
 */
export function normalizeRelativePath(input: string): string {
  if (input.includes('\0')) {
    throw new SharePathError('Path contains a null byte', 'bad_request')
  }

  const segments: string[] = []
  for (const raw of input.replace(/\\/g, '/').split('/')) {
    if (!raw || raw === '.') {
      continue
    }
    if (raw === '..') {
      if (segments.length === 0) {
        throw new SharePathError('Path escapes the share root')
      }
      segments.pop()
      continue
    }
    segments.push(raw)
  }

  return segments.join('/')
}

/** Join a parent directory with a child name, both relative to the root. */
export function joinRelative(parent: string, name: string): string {
  const normalizedParent = normalizeRelativePath(parent)
  return normalizedParent
    ? `${normalizedParent}/${name}`
    : name
}

/** True for names that are hidden on POSIX-like file systems. */
export function isHiddenName(name: string): boolean {
  return name.startsWith('.')
}

function assertWithinRoot(root: string, target: string): void {
  const relative = relativePath(root, target)
  if (relative === '..' || relative.startsWith(`..${sep}`) || isAbsolute(relative)) {
    throw new SharePathError('Path escapes the share root')
  }
}

/**
 * Resolve a relative path against the share root using lexical rules only.
 *
 * This never touches the file system, so it is safe to call before the path
 * exists, for example when computing an upload target.
 */
export function resolveWithinRoot(root: string, relative: string): string {
  const absoluteRoot = resolve(root)
  const normalized = normalizeRelativePath(relative)
  const target = normalized
    ? resolve(absoluteRoot, ...normalized.split('/'))
    : absoluteRoot

  assertWithinRoot(absoluteRoot, target)
  return target
}

/**
 * Resolve real paths against the same canonical root for an entire operation.
 */
export async function createRealPathResolver(root: string): Promise<(relative: string) => Promise<string>> {
  const realRoot = await realpath(resolve(root))

  return async (relative: string) => {
    const lexical = resolveWithinRoot(realRoot, relative)
    if (lexical === realRoot) {
      return realRoot
    }

    const target = await realpath(lexical)
    assertWithinRoot(realRoot, target)
    return target
  }
}

/** Resolve a relative path and make sure it stays inside the canonical root. */
export async function resolveRealPathWithinRoot(root: string, relative: string): Promise<string> {
  const path = normalizeRelativePath(relative)
  const resolvePath = await createRealPathResolver(root)
  try {
    return await resolvePath(path)
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
    const parent = await resolvePath(posix.dirname(path))
    return resolveWithinRoot(parent, basename(path))
  }
}
