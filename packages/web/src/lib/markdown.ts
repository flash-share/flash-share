import MarkdownIt from 'markdown-it'

/**
 * Markdown renderer with raw HTML disabled.
 *
 * Disabling raw HTML keeps a shared markdown file from injecting markup into
 * the page, and markdown-it already rejects unsafe link schemes.
 */
const renderer = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
})

export function renderMarkdown(source: string): string {
  return renderer.render(source)
}
