import { showToast } from './toast'

export async function copyLink(url: string, link?: HTMLAnchorElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(url)
    showToast('Link copied to clipboard')
  }
  catch {
    const selection = window.getSelection()
    if (link?.isConnected && selection) {
      selection.selectAllChildren(link)
      showToast('Link selected. Copy it manually.', 'error')
      return
    }
    showToast('Could not access the clipboard', 'error')
  }
}
