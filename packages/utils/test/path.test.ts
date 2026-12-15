import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  isHiddenName,
  joinRelative,
  normalizeRelativePath,
  resolveRealPathWithinRoot,
  resolveWithinRoot,
  SharePathError,
} from '../src/node'

describe('normalizeRelativePath', () => {
  it('normalizes separators and redundant segments', () => {
    expect(normalizeRelativePath('a\\b/c')).toBe('a/b/c')
    expect(normalizeRelativePath('/a//b/')).toBe('a/b')
    expect(normalizeRelativePath('./a/./b')).toBe('a/b')
    expect(normalizeRelativePath('a/b/../c')).toBe('a/c')
    expect(normalizeRelativePath('')).toBe('')
  })

  it('rejects paths that climb above the root', () => {
    expect(() => normalizeRelativePath('../secret')).toThrow(SharePathError)
    expect(() => normalizeRelativePath('a/../../secret')).toThrow(SharePathError)
  })

  it('rejects null bytes', () => {
    expect(() => normalizeRelativePath('a\u0000b')).toThrow(SharePathError)
  })
})

describe('joinRelative', () => {
  it('joins names under a parent', () => {
    expect(joinRelative('', 'file.txt')).toBe('file.txt')
    expect(joinRelative('a', 'file.txt')).toBe('a/file.txt')
  })
})

describe('isHiddenName', () => {
  it('detects dotfiles', () => {
    expect(isHiddenName('.env')).toBe(true)
    expect(isHiddenName('file.txt')).toBe(false)
  })
})

describe('resolveWithinRoot', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'flash-share-path-'))
    await mkdir(join(root, 'a'), { recursive: true })
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('resolves a path inside the root', () => {
    expect(resolveWithinRoot(root, 'a/file.txt')).toBe(join(root, 'a', 'file.txt'))
  })

  it('rejects a path outside the root', () => {
    expect(() => resolveWithinRoot(root, '../outside')).toThrow(SharePathError)
  })
})

/**
 * Create a symlink and report whether the platform allows it.
 *
 * Windows only permits symlink creation for administrators or when Developer
 * Mode is enabled, so the related assertions are skipped in that case.
 */
async function createSymlink(target: string, link: string, type: 'file' | 'dir'): Promise<boolean> {
  try {
    await symlink(target, link, type)
    return true
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') {
      return false
    }
    throw error
  }
}

describe('resolveRealPathWithinRoot', () => {
  let root: string
  let outside: string

  beforeEach(async () => {
    const base = await mkdtemp(join(tmpdir(), 'flash-share-symlink-'))
    root = join(base, 'share')
    outside = join(base, 'outside')
    await mkdir(join(root, 'nested'), { recursive: true })
    await mkdir(outside, { recursive: true })
    await writeFile(join(outside, 'secret.txt'), 'top secret')
  })

  afterEach(async () => {
    await rm(join(root, '..'), { recursive: true, force: true })
  })

  it('allows a symlink that stays inside the root', async (ctx) => {
    if (!await createSymlink(join(root, 'nested'), join(root, 'link'), 'dir')) {
      ctx.skip()
      return
    }
    const resolved = await resolveRealPathWithinRoot(root, 'link')
    expect(resolved).toBe(join(root, 'nested'))
  })

  it('blocks a symlink that points outside the root', async (ctx) => {
    if (!await createSymlink(outside, join(root, 'escape'), 'dir')) {
      ctx.skip()
      return
    }
    await expect(resolveRealPathWithinRoot(root, 'escape')).rejects.toThrow(SharePathError)
  })

  it('blocks a symlinked file that points outside the root', async (ctx) => {
    if (!await createSymlink(join(outside, 'secret.txt'), join(root, 'secret.txt'), 'file')) {
      ctx.skip()
      return
    }
    await expect(resolveRealPathWithinRoot(root, 'secret.txt')).rejects.toThrow(SharePathError)
  })
})
