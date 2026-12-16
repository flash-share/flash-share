/**
 * Shared protocol types between the Flash Share server and the web client.
 *
 * The protocol is intentionally additive: the server may introduce new
 * optional fields without breaking an older client.
 */

export type ShareEntryType = 'file' | 'directory' | 'symlink'

/**
 * How a file should be presented in the browser.
 *
 * `none` means the client must offer a download instead of an inline preview.
 */
export type SharePreviewKind
  = | 'image'
    | 'text'
    | 'code'
    | 'markdown'
    | 'pdf'
    | 'audio'
    | 'video'
    | 'archive'
    | 'none'

export interface ShareEntry {
  /** File or directory name, without any path segments. */
  name: string
  /** POSIX-style path relative to the share root. The root itself is `''`. */
  path: string
  type: ShareEntryType
  /** Size in bytes. Directories report 0. */
  size: number
  /** Last modification time as an ISO 8601 string. */
  modifiedAt: string
  /** Best-effort MIME type derived from the file extension. */
  mimeType: string
  /** Lower-case extension without the leading dot, or an empty string. */
  extension: string
  previewKind: SharePreviewKind
}

export interface ShareTotals {
  files: number
  directories: number
  /** Total size in bytes of every file below the share root. */
  size: number
  /** True when the scan hit its entry budget and the totals are partial. */
  truncated: boolean
}

export interface ShareDirectoryListing {
  /** POSIX-style path relative to the share root. */
  path: string
  /** Parent directory path, or `null` for the share root. */
  parent: string | null
  entries: ShareEntry[]
}

export interface ShareSearchResult {
  entries: ShareEntry[]
  /** True when the scan hit its entry budget and the matches are partial. */
  truncated: boolean
}

export interface ShareFileInfo {
  entry: ShareEntry
  /** True when the server may serve the raw bytes for this file. */
  downloadable: boolean
  /** True when the server may return decoded text content for this file. */
  previewable: boolean
}

export interface ShareSessionInfo {
  /** Human readable share title. */
  name: string
  /** Basename of the shared root. */
  rootName: string
  /** True when the share root points at a single file instead of a directory. */
  singleFile: boolean
  localUrl: string
  publicUrl?: string
  /** True when recipients may upload files back into the share root. */
  writeEnabled: boolean
  /** True when a token is required to reach the share. */
  authRequired: boolean
  /** True when dotfiles are hidden from directory listings. */
  hiddenExcluded: boolean
  createdAt: string
  totals: ShareTotals
}

export interface ShareContentPayload {
  entry: ShareEntry
  /** Decoded text content, truncated to the server preview budget. */
  content: string
  /** True when the file was longer than the preview budget. */
  truncated: boolean
  /** Line ending style detected in the source file. */
  lineEnding: 'lf' | 'crlf' | 'mixed' | 'none'
}

export interface ShareUploadResult {
  /** POSIX-style path relative to the share root. */
  path: string
  name: string
  size: number
}

export interface ShareApiError {
  error: string
  /** Machine readable reason code. */
  code:
    | 'unauthorized'
    | 'forbidden'
    | 'not_found'
    | 'bad_request'
    | 'not_a_directory'
    | 'not_a_file'
    | 'too_large'
    | 'unsupported'
    | 'conflict'
    | 'internal'
}
