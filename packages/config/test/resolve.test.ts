import { describe, expect, it } from 'vitest'
import { resolveFlashShareOptions, validateFlashShareConfig } from '../src/index'

describe('resolveFlashShareOptions', () => {
  it('uses safe defaults', () => {
    const resolved = resolveFlashShareOptions({ config: {}, env: {}, cwd: '/tmp' })
    expect(resolved.host).toBe('127.0.0.1')
    expect(resolved.port).toBe(4526)
    expect(resolved.mode).toBe('quick')
    expect(resolved.tunnel).toBe(true)
    expect(resolved.write).toBe(false)
    expect(resolved.token).toBeUndefined()
    expect(resolved.showHidden).toBe(false)
  })

  it('prefers cli flags over environment and config', () => {
    const resolved = resolveFlashShareOptions({
      config: {
        server: { port: 5000 },
        tunnel: { mode: 'named' },
        share: { write: true },
      },
      cli: { port: 6000, mode: 'quick', write: false },
      env: { FLASH_SHARE_PORT: '7000', FLASH_SHARE_MODE: 'named' },
      cwd: '/tmp',
    })
    expect(resolved.port).toBe(6000)
    expect(resolved.mode).toBe('quick')
    expect(resolved.write).toBe(false)
  })

  it('falls back to environment variables', () => {
    const resolved = resolveFlashShareOptions({
      config: {},
      env: {
        FLASH_SHARE_PORT: '7000',
        FLASH_SHARE_HOST: '0.0.0.0',
        FLASH_SHARE_MODE: 'named',
        FLASH_SHARE_TOKEN: 'secret',
        FLASH_SHARE_WRITE: 'true',
      },
      cwd: '/tmp',
    })
    expect(resolved.port).toBe(7000)
    expect(resolved.host).toBe('0.0.0.0')
    expect(resolved.mode).toBe('named')
    expect(resolved.token).toBe('secret')
    expect(resolved.write).toBe(true)
  })

  it('rejects an invalid port', () => {
    expect(() => resolveFlashShareOptions({
      config: {},
      cli: { port: 'abc' },
      env: {},
    })).toThrow(TypeError)
  })

  it('rejects an invalid tunnel mode', () => {
    expect(() => resolveFlashShareOptions({
      config: {},
      cli: { mode: 'nope' as never },
      env: {},
    })).toThrow(TypeError)
  })
})

describe('validateFlashShareConfig', () => {
  it('accepts a valid config', () => {
    expect(() => validateFlashShareConfig({
      server: { host: '127.0.0.1', port: 4526 },
      tunnel: { mode: 'quick' },
      share: { write: true, token: 'secret' },
    })).not.toThrow()
  })

  it('rejects unknown fields', () => {
    expect(() => validateFlashShareConfig({ unknown: true })).toThrow(TypeError)
  })

  it('rejects an invalid port', () => {
    expect(() => validateFlashShareConfig({
      server: { port: 0 },
    })).toThrow(TypeError)
    expect(() => validateFlashShareConfig({
      server: { port: 'x' },
    })).toThrow(TypeError)
  })

  it('rejects an invalid mode', () => {
    expect(() => validateFlashShareConfig({
      tunnel: { mode: 'other' },
    })).toThrow(TypeError)
  })
})
