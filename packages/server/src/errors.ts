import type { ShareApiError } from '@flash-share/types'
import { SharePathError } from '@flash-share/utils/node'

const STATUS_BY_CODE: Record<ShareApiError['code'], number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  bad_request: 400,
  not_a_directory: 400,
  not_a_file: 400,
  too_large: 413,
  unsupported: 415,
  conflict: 409,
  internal: 500,
}

/** An error that can be reported to the client with a stable machine code. */
export class ShareApiException extends Error {
  readonly code: ShareApiError['code']
  readonly status: number

  constructor(code: ShareApiError['code'], message: string) {
    super(message)
    this.name = 'ShareApiException'
    this.code = code
    this.status = STATUS_BY_CODE[code]
  }
}

export function toShareApiError(error: unknown): ShareApiException {
  if (error instanceof ShareApiException) {
    return error
  }

  if (error instanceof SharePathError) {
    return new ShareApiException(error.code, error.message)
  }

  const code = (error as { code?: unknown } | undefined)?.code
  if (code === 'ENOENT') {
    return new ShareApiException('not_found', 'The requested path does not exist')
  }
  if (code === 'ENOTDIR') {
    return new ShareApiException('not_a_directory', 'The requested path is not a directory')
  }
  if (code === 'EISDIR') {
    return new ShareApiException('not_a_file', 'The requested path is a directory')
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return new ShareApiException('forbidden', 'Access to the requested path is denied')
  }

  return new ShareApiException('internal', error instanceof Error
    ? error.message
    : String(error))
}
