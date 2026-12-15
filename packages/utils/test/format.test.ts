import { describe, expect, it } from 'vitest'
import { formatBytes, formatDateTime, formatRelativeTime } from '../src/index'

describe('formatBytes', () => {
  it('formats byte counts', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB')
  })

  it('returns a placeholder for invalid input', () => {
    expect(formatBytes(-1)).toBe('—')
    expect(formatBytes(Number.NaN)).toBe('—')
  })
})

describe('formatDateTime', () => {
  it('formats a local timestamp', () => {
    expect(formatDateTime(new Date(2026, 0, 2, 3, 4))).toBe('2026-01-02 03:04')
  })

  it('returns a placeholder for invalid input', () => {
    expect(formatDateTime('not a date')).toBe('—')
  })
})

describe('formatRelativeTime', () => {
  const now = new Date(2026, 0, 2, 12, 0)

  it('describes recent timestamps', () => {
    expect(formatRelativeTime(new Date(2026, 0, 2, 11, 59, 50), now)).toBe('just now')
    expect(formatRelativeTime(new Date(2026, 0, 2, 11, 55), now)).toBe('5 minutes ago')
    expect(formatRelativeTime(new Date(2026, 0, 2, 9, 0), now)).toBe('3 hours ago')
    expect(formatRelativeTime(new Date(2026, 0, 1, 12, 0), now)).toBe('1 day ago')
  })
})
