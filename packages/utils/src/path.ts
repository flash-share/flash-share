import { realpath } from 'node:fs/promises'
import { basename, dirname, resolve, sep } from 'node:path'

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

  if (target !== absoluteRoot && !target.startsWith(`${absoluteRoot}${sep}`)) {
    throw new SharePathError('Path escapes the share root')
  }

  return target
}

/**
 * Resolve a relative path and make sure the real file stays inside the root.
 *
 * Symlinks are resolved before the containment check, so a link pointing
 * outside the share root is rejected instead of leaking the file system.
 */
export async function resolveRealPathWithinRoot(root: string, relative: string): Promise<string> {
  const lexical = resolveWithinRoot(root, relative)
  const realRoot = await realpath(resolve(root))

  let realTarget: string
  try {
    realTarget = await realpath(lexical)
  }
  catch {
    // The target may not exist yet, for example for a new upload. Validate the
    // parent directory instead and keep the requested file name.
    const realParent = await realpath(dirname(lexical))
    const candidate = resolve(realParent, basename(lexical))
    if (candidate !== realParent && !candidate.startsWith(`${realParent}${sep}`)) {
      throw new SharePathError('Path escapes the share root')
    }
    return candidate
  }

  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
    throw new SharePathError('Path escapes the share root')
  }

  return realTarget
}
