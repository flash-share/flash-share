const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const

/** Render a byte count in a compact, human readable form. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—'
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }

  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }

  const rounded = value >= 100
    ? value.toFixed(0)
    : value.toFixed(1)
  return `${rounded} ${BYTE_UNITS[unit]}`
}

function pad(value: number): string {
  return value < 10
    ? `0${value}`
    : String(value)
}

/** Render an ISO timestamp as a local `YYYY-MM-DD HH:mm` string. */
export function formatDateTime(input: string | number | Date): string {
  const date = input instanceof Date
    ? input
    : new Date(input)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return [
    date.getFullYear(),
    '-',
    pad(date.getMonth() + 1),
    '-',
    pad(date.getDate()),
    ' ',
    pad(date.getHours()),
    ':',
    pad(date.getMinutes()),
  ].join('')
}

/** Render a timestamp relative to now, for example `3 minutes ago`. */
export function formatRelativeTime(input: string | number | Date, now: Date = new Date()): string {
  const date = input instanceof Date
    ? input
    : new Date(input)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  const seconds = Math.round((now.getTime() - date.getTime()) / 1000)
  const absolute = Math.abs(seconds)

  if (absolute < 45) {
    return 'just now'
  }

  const units: [number, string][] = [
    [31557600, 'year'],
    [2629800, 'month'],
    [604800, 'week'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ]

  const match = units.find(([size]) => absolute >= size)
  if (!match) {
    return 'just now'
  }

  const [size, label] = match
  const amount = Math.max(1, Math.floor(absolute / size))
  const plural = amount === 1
    ? label
    : `${label}s`
  return seconds >= 0
    ? `${amount} ${plural} ago`
    : `in ${amount} ${plural}`
}
