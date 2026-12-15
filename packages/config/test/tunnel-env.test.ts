import { describe, expect, it } from 'vitest'
import { resolveFlashShareOptions } from '../src/index'

describe('named tunnel environment', () => {
  it('reads the Flash Share variables', () => {
    const resolved = resolveFlashShareOptions({
      config: {},
      env: {
        FLASH_SHARE_MODE: 'named',
        FLASH_SHARE_ZONE: 'example.com',
        FLASH_SHARE_SUBDOMAIN: 'fs-{rand:4}',
      },
      cwd: '/tmp',
    })

    expect(resolved.mode).toBe('named')
    expect(resolved.zone).toBe('example.com')
    expect(resolved.subdomain).toBe('fs-{rand:4}')
  })

  it('shares the Flash Nexus variables with flash-debug', () => {
    const resolved = resolveFlashShareOptions({
      config: {},
      env: {
        FLASH_NEXUS_MODE: 'named',
        FLASH_NEXUS_ZONE: 'example.com',
        FLASH_NEXUS_SUBDOMAIN: 'fs-{rand:4}',
      },
      cwd: '/tmp',
    })

    expect(resolved.mode).toBe('named')
    expect(resolved.zone).toBe('example.com')
    expect(resolved.subdomain).toBe('fs-{rand:4}')
  })

  it('ignores the Flash Debug variables', () => {
    const resolved = resolveFlashShareOptions({
      config: {},
      env: {
        FLASH_DEBUG_MODE: 'named',
        FLASH_DEBUG_ZONE: 'example.com',
        FLASH_DEBUG_SUBDOMAIN: 'fs-{rand:4}',
      },
      cwd: '/tmp',
    })

    expect(resolved.mode).toBe('quick')
    expect(resolved.zone).toBeUndefined()
    expect(resolved.subdomain).toBeUndefined()
  })

  it('prefers Flash Share variables over the shared ones', () => {
    const resolved = resolveFlashShareOptions({
      config: {},
      env: {
        FLASH_SHARE_MODE: 'quick',
        FLASH_SHARE_ZONE: 'share.example.com',
        FLASH_NEXUS_MODE: 'named',
        FLASH_NEXUS_ZONE: 'example.com',
      },
      cwd: '/tmp',
    })

    expect(resolved.mode).toBe('quick')
    expect(resolved.zone).toBe('share.example.com')
  })

  it('reads the zone from the DNS variables', () => {
    const resolved = resolveFlashShareOptions({
      config: {},
      env: {
        FLASH_NEXUS_MODE: 'named',
        FLASH_DNS_ZONE: 'example.com',
      },
      cwd: '/tmp',
    })

    expect(resolved.mode).toBe('named')
    expect(resolved.zone).toBe('example.com')
  })
})
