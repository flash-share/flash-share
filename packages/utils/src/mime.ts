import type { SharePreviewKind } from '@flash-share/types'

const MIME_TYPES: Record<string, string> = {
  // Images
  'avif': 'image/avif',
  'bmp': 'image/bmp',
  'gif': 'image/gif',
  'heic': 'image/heic',
  'ico': 'image/x-icon',
  'jpeg': 'image/jpeg',
  'jpg': 'image/jpeg',
  'png': 'image/png',
  'svg': 'image/svg+xml',
  'webp': 'image/webp',

  // Video
  'avi': 'video/x-msvideo',
  'm4v': 'video/x-m4v',
  'mkv': 'video/x-matroska',
  'mov': 'video/quicktime',
  'mp4': 'video/mp4',
  'webm': 'video/webm',

  // Audio
  'aac': 'audio/aac',
  'flac': 'audio/flac',
  'm4a': 'audio/mp4',
  'mp3': 'audio/mpeg',
  'oga': 'audio/ogg',
  'ogg': 'audio/ogg',
  'opus': 'audio/ogg',
  'wav': 'audio/wav',

  // Documents
  'doc': 'application/msword',
  'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'md': 'text/markdown',
  'markdown': 'text/markdown',
  'pdf': 'application/pdf',
  'ppt': 'application/vnd.ms-powerpoint',
  'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'rtf': 'application/rtf',
  'xls': 'application/vnd.ms-excel',
  'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',

  // Web and data
  'css': 'text/css',
  'csv': 'text/csv',
  'htm': 'text/html',
  'html': 'text/html',
  'json': 'application/json',
  'jsonc': 'application/json',
  'js': 'text/javascript',
  'jsx': 'text/javascript',
  'mjs': 'text/javascript',
  'cjs': 'text/javascript',
  'toml': 'application/toml',
  'ts': 'text/typescript',
  'tsx': 'text/typescript',
  'txt': 'text/plain',
  'xml': 'application/xml',
  'yaml': 'application/yaml',
  'yml': 'application/yaml',

  // Source code
  'bash': 'text/x-shellscript',
  'c': 'text/x-c',
  'cc': 'text/x-c',
  'cpp': 'text/x-c',
  'cs': 'text/x-csharp',
  'css_': 'text/css',
  'go': 'text/x-go',
  'h': 'text/x-c',
  'hpp': 'text/x-c',
  'ini': 'text/plain',
  'java': 'text/x-java-source',
  'kt': 'text/x-kotlin',
  'log': 'text/plain',
  'lua': 'text/x-lua',
  'php': 'text/x-php',
  'py': 'text/x-python',
  'rb': 'text/x-ruby',
  'rs': 'text/rust',
  'sh': 'text/x-shellscript',
  'sql': 'application/sql',
  'swift': 'text/x-swift',
  'vue': 'text/x-vue',
  'zig': 'text/zig',

  // Archives
  '7z': 'application/x-7z-compressed',
  'bz2': 'application/x-bzip2',
  'gz': 'application/gzip',
  'rar': 'application/vnd.rar',
  'tar': 'application/x-tar',
  'tgz': 'application/gzip',
  'xz': 'application/x-xz',
  'zip': 'application/zip',

  // Fonts
  'eot': 'application/vnd.ms-fontobject',
  'otf': 'font/otf',
  'ttf': 'font/ttf',
  'woff': 'font/woff',
  'woff2': 'font/woff2',
}

/** Extensions rendered as plain text rather than as syntax highlighted code. */
const PLAIN_TEXT_EXTENSIONS = new Set([
  'csv',
  'env',
  'gitignore',
  'ini',
  'log',
  'md',
  'markdown',
  'txt',
])

const CODE_EXTENSIONS = new Set([
  'bash',
  'c',
  'cc',
  'cpp',
  'cs',
  'go',
  'h',
  'hpp',
  'java',
  'js',
  'jsx',
  'kt',
  'lua',
  'mjs',
  'cjs',
  'php',
  'py',
  'rb',
  'rs',
  'sh',
  'sql',
  'swift',
  'toml',
  'ts',
  'tsx',
  'vue',
  'xml',
  'yaml',
  'yml',
  'zig',
])

/** Lower-case extension without the leading dot, or an empty string. */
export function extensionOf(name: string): string {
  const base = name.slice(name.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) {
    return ''
  }
  return base.slice(dot + 1).toLowerCase()
}

/** Best-effort MIME type for a file name. */
export function mimeTypeFor(name: string): string {
  const extension = extensionOf(name)
  if (!extension) {
    return 'application/octet-stream'
  }
  return MIME_TYPES[extension] ?? 'application/octet-stream'
}

/** Decide how the web client should present a file. */
export function previewKindFor(name: string, mimeType?: string): SharePreviewKind {
  const extension = extensionOf(name)
  const mime = mimeType ?? mimeTypeFor(name)

  if (mime.startsWith('image/')) {
    return 'image'
  }
  if (mime.startsWith('audio/')) {
    return 'audio'
  }
  if (mime.startsWith('video/')) {
    return 'video'
  }
  if (mime === 'application/pdf') {
    return 'pdf'
  }
  if (extension === 'md' || extension === 'markdown') {
    return 'markdown'
  }
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml' || mime === 'application/yaml' || mime === 'application/toml') {
    return PLAIN_TEXT_EXTENSIONS.has(extension)
      ? 'text'
      : 'code'
  }
  if (mime === 'application/zip' || mime === 'application/gzip' || mime === 'application/x-tar' || mime === 'application/x-7z-compressed' || mime === 'application/vnd.rar' || mime === 'application/x-bzip2' || mime === 'application/x-xz') {
    return 'archive'
  }
  if (CODE_EXTENSIONS.has(extension)) {
    return 'code'
  }

  return 'none'
}
