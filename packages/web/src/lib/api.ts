import type {
  ShareContentPayload,
  ShareDirectoryListing,
  ShareFileInfo,
  ShareSearchResult,
  ShareSessionInfo,
  ShareUploadResult,
} from '@flash-share/types'

const TOKEN_STORAGE_KEY = 'flash-share:token'

export class ShareApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(message: string, code: string, status: number) {
    super(message)
    this.name = 'ShareApiError'
    this.code = code
    this.status = status
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }
}

function readStorage(): string | undefined {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? undefined
  }
  catch {
    return undefined
  }
}

function writeStorage(token: string | undefined): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
    }
    else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY)
    }
  }
  catch {
    // Private browsing modes can refuse storage; the token still works in memory.
  }
}

/** Read the token from the share link, either as a query or as a fragment. */
export function tokenFromLocation(): string | undefined {
  const url = new URL(window.location.href)
  const query = url.searchParams.get('token')
  if (query) {
    return query
  }

  const hash = url.hash.replace(/^#/, '')
  if (!hash) {
    return undefined
  }
  const params = new URLSearchParams(hash)
  return params.get('token') ?? undefined
}

export function storedToken(): string | undefined {
  return readStorage()
}

export function rememberToken(token: string | undefined): void {
  writeStorage(token)
}

let activeToken: string | undefined = readStorage()

export function setActiveToken(token: string | undefined): void {
  activeToken = token
  writeStorage(token)
}

async function request<T>(path: string, init: RequestInit = {}, errorLabel = 'Request failed'): Promise<T> {
  const headers = new Headers(init.headers)
  if (activeToken && !headers.has('x-flash-share-token')) {
    headers.set('x-flash-share-token', activeToken)
  }
  const response = await fetch(path, { ...init, headers })

  if (!response.ok) {
    let message = `${errorLabel} with HTTP ${response.status}`
    let code = 'internal'
    try {
      const payload = await response.json() as { error?: string, code?: string }
      if (payload.error) {
        message = payload.error
      }
      if (payload.code) {
        code = payload.code
      }
    }
    catch {
      // Keep the generic message when the body is not JSON.
    }
    throw new ShareApiError(message, code, response.status)
  }

  return await response.json() as T
}

/**
 * Append the active token to a direct URL.
 *
 * Media elements such as <img> and <video> cannot send custom headers, so
 * the token travels as a query parameter for those requests.
 */
export function withToken(url: string): string {
  if (!activeToken) {
    return url
  }
  const separator = url.includes('?')
    ? '&'
    : '?'
  return `${url}${separator}token=${encodeURIComponent(activeToken)}`
}

export const shareApi = {
  session: (signal?: AbortSignal): Promise<ShareSessionInfo> =>
    request<ShareSessionInfo>('/api/v1/session', { signal }),

  tree: (path: string, signal?: AbortSignal): Promise<ShareDirectoryListing> =>
    request<ShareDirectoryListing>(`/api/v1/tree?path=${encodeURIComponent(path)}`, { signal }),

  file: (path: string, signal?: AbortSignal): Promise<ShareFileInfo> =>
    request<ShareFileInfo>(`/api/v1/file?path=${encodeURIComponent(path)}`, { signal }),

  search: (query: string, signal?: AbortSignal): Promise<ShareSearchResult> =>
    request<ShareSearchResult>(`/api/v1/search?q=${encodeURIComponent(query)}`, { signal }),

  content: (path: string, signal?: AbortSignal): Promise<ShareContentPayload> =>
    request<ShareContentPayload>(`/api/v1/content?path=${encodeURIComponent(path)}`, { signal }),

  downloadUrl: (path: string): string =>
    `/api/v1/download?path=${encodeURIComponent(path)}`,

  rawUrl: (path: string): string =>
    `/api/v1/raw?path=${encodeURIComponent(path)}`,

  archiveUrl: (path: string): string =>
    `/api/v1/archive?path=${encodeURIComponent(path)}`,

  async upload(path: string, files: File[]): Promise<ShareUploadResult[]> {
    const form = new FormData()
    for (const file of files) {
      form.append('files', file, file.name)
    }

    const payload = await request<{ uploaded: ShareUploadResult[] }>(
      `/api/v1/upload?path=${encodeURIComponent(path)}`,
      { method: 'POST', body: form },
      'Upload failed',
    )
    return payload.uploaded
  },
}
