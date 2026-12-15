import type { ShareSessionInfo } from '@flash-share/types'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Buffer } from 'node:buffer'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { resolveRealPathWithinRoot } from '@flash-share/utils/node'
import { ShareApiException, toShareApiError } from './errors'
import { describePath, listDirectory, readTextPreview, scanTotals } from './files'
import { assertAuthorized, extractToken } from './security'
import { serveStatic } from './static'
import { collectArchiveEntries, handleUpload, streamArchive, streamFile } from './transfer'

export interface ShareRequestContext {
  root: string
  name: string
  token?: string
  write: boolean
  showHidden: boolean
  publicUrl?: string
  resolvePublicUrl?: () => string | undefined
  localUrl: string
  webRoot?: string
  maxPreviewBytes: number
  maxUploadBytes: number
  createdAt: string
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-length', String(Buffer.byteLength(body)))
  response.end(body)
}

function lastSegment(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? ''
}

export function createShareHandler(context: ShareRequestContext) {
  let totalsCache: { value: ShareSessionInfo['totals'], expiresAt: number } | undefined

  async function buildSession(): Promise<ShareSessionInfo> {
    const now = Date.now()
    if (!totalsCache || totalsCache.expiresAt < now) {
      totalsCache = {
        value: await scanTotals({ root: context.root, showHidden: context.showHidden }),
        expiresAt: now + 10_000,
      }
    }

    const rootStats = await stat(context.root)

    return {
      name: context.name,
      rootName: basename(context.root),
      singleFile: !rootStats.isDirectory(),
      localUrl: context.localUrl,
      publicUrl: context.resolvePublicUrl?.() ?? context.publicUrl,
      writeEnabled: context.write,
      authRequired: Boolean(context.token),
      hiddenExcluded: !context.showHidden,
      createdAt: context.createdAt,
      totals: totalsCache.value,
    }
  }

  async function handleApi(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> {
    const pathname = url.pathname

    switch (pathname) {
      case '/api/v1/session':
        sendJson(response, 200, await buildSession())
        return

      case '/api/v1/tree': {
        const listing = await listDirectory({
          root: context.root,
          showHidden: context.showHidden,
          path: url.searchParams.get('path') ?? '',
        })
        sendJson(response, 200, listing)
        return
      }

      case '/api/v1/file': {
        const info = await describePath({
          root: context.root,
          showHidden: context.showHidden,
          path: url.searchParams.get('path') ?? '',
        })
        sendJson(response, 200, info)
        return
      }

      case '/api/v1/content': {
        const target = url.searchParams.get('path') ?? ''
        const absolute = await resolveRealPathWithinRoot(context.root, target)
        const stats = await stat(absolute).catch(() => undefined)
        if (!stats) {
          throw new ShareApiException('not_found', `Not found: ${target}`)
        }
        if (!stats.isFile()) {
          throw new ShareApiException('not_a_file', 'Only files can be previewed')
        }
        const payload = await readTextPreview(absolute, context.maxPreviewBytes)
        sendJson(response, 200, payload)
        return
      }

      case '/api/v1/download':
      case '/api/v1/raw': {
        const target = url.searchParams.get('path') ?? ''
        const absolute = await resolveRealPathWithinRoot(context.root, target)
        const stats = await stat(absolute).catch(() => undefined)
        if (!stats) {
          throw new ShareApiException('not_found', `Not found: ${target}`)
        }
        if (!stats.isFile()) {
          throw new ShareApiException('not_a_file', 'Only files can be downloaded')
        }
        await streamFile({
          request,
          response,
          absolutePath: absolute,
          name: lastSegment(target),
          mimeType: (await describePath({ root: context.root, showHidden: context.showHidden, path: target })).entry.mimeType,
          size: stats.size,
          disposition: pathname.endsWith('/raw')
            ? 'inline'
            : 'attachment',
        })
        return
      }

      case '/api/v1/archive': {
        const target = url.searchParams.get('path') ?? ''
        const entries = await collectArchiveEntries({
          root: context.root,
          showHidden: context.showHidden,
          path: target,
        })
        await streamArchive({
          request,
          response,
          entries,
          name: lastSegment(target) || basename(context.root),
        })
        return
      }

      case '/api/v1/upload': {
        if (!context.write) {
          throw new ShareApiException('forbidden', 'Uploads are disabled for this share')
        }
        const results = await handleUpload({
          request,
          response,
          root: context.root,
          showHidden: context.showHidden,
          targetPath: url.searchParams.get('path') ?? '',
          maxBytes: context.maxUploadBytes,
        })
        sendJson(response, 200, { uploaded: results })
        return
      }

      default:
        throw new ShareApiException('not_found', `Unknown API route: ${pathname}`)
    }
  }

  return async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`)

      let pathname: string
      try {
        pathname = decodeURIComponent(url.pathname)
      }
      catch {
        throw new ShareApiException('bad_request', 'The request path is not valid')
      }

      if (pathname === '/healthz') {
        sendJson(response, 200, { status: 'ok', name: context.name })
        return
      }

      if (pathname.startsWith('/api/')) {
        assertAuthorized(context.token, extractToken(request))
        await handleApi(request, response, url)
        return
      }

      await serveStatic({
        request,
        response,
        webRoot: context.webRoot,
        pathname,
      })
    }
    catch (error) {
      const apiError = toShareApiError(error)
      if (response.headersSent) {
        response.destroy()
        return
      }
      sendJson(response, apiError.status, {
        error: apiError.message,
        code: apiError.code,
      })
    }
  }
}
