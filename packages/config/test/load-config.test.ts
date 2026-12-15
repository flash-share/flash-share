import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadFlashShareConfig, resolveFlashShareOptions } from '../src/index'

describe('loadFlashShareConfig', () => {
  let cwd: string

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'flash-share-config-'))
  })

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true })
  })

  it('loads a TypeScript config file', async () => {
    await writeFile(
      join(cwd, 'flash-share.config.ts'),
      [
        'export default {',
        '  server: { port: 4999 },',
        '  tunnel: { mode: \'named\', zone: \'example.com\' },',
        '  share: { write: true, showHidden: true },',
        '}',
      ].join('\n'),
      'utf8',
    )

    const loaded = await loadFlashShareConfig({ cwd })
    expect(loaded.config.server?.port).toBe(4999)
    expect(loaded.config.tunnel?.mode).toBe('named')
    expect(loaded.config.share?.write).toBe(true)

    const resolved = resolveFlashShareOptions({ config: loaded.config, env: {}, cwd })
    expect(resolved.port).toBe(4999)
    expect(resolved.mode).toBe('named')
    expect(resolved.write).toBe(true)
    expect(resolved.showHidden).toBe(true)
  })

  it('rejects an unknown configuration field', async () => {
    await writeFile(
      join(cwd, 'flash-share.config.ts'),
      'export default { unknown: true }',
      'utf8',
    )

    await expect(loadFlashShareConfig({ cwd })).rejects.toThrow(TypeError)
  })
})
