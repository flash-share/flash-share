<script setup lang="ts">
import type { ShareDirectoryListing, ShareEntry, ShareSearchResult, ShareSessionInfo } from '@flash-share/types'
import { formatBytes } from '@flash-share/utils'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppToast from './components/AppToast.vue'
import FileCard from './components/FileCard.vue'
import IconGlyph from './components/IconGlyph.vue'
import TokenGate from './components/TokenGate.vue'
import UploadPanel from './components/UploadPanel.vue'
import { shareApi, setActiveToken, ShareApiError, tokenFromLocation, withToken } from './lib/api'
import { copyLink } from './lib/clipboard'

const PreviewModal = defineAsyncComponent(() => import('./components/PreviewModal.vue'))
const QrDialog = defineAsyncComponent(() => import('./components/QrDialog.vue'))
const HelpDialog = defineAsyncComponent(() => import('./components/HelpDialog.vue'))

const session = ref<ShareSessionInfo | null>(null)
const listing = ref<ShareDirectoryListing | null>(null)
const currentPath = ref('')
const loading = ref(false)
const error = ref('')
const unauthorized = ref(false)
const tokenError = ref('')
const searchInput = ref<HTMLInputElement>()
const search = ref('')
const searchResults = ref<ShareSearchResult | null>(null)
const searching = ref(false)
const searchError = ref('')
const previewEntry = ref<ShareEntry | null>(null)
const qrOpen = ref(false)
const helpOpen = ref(false)
const uploadOpen = ref(false)

let pathRequest: AbortController | undefined
let sessionRequest: AbortController | undefined

const breadcrumbs = computed(() => {
  const crumbs: { name: string, path: string }[] = [
    { name: session.value?.rootName ?? 'Share', path: '' },
  ]

  let accumulated = ''
  for (const part of currentPath.value ? currentPath.value.split('/') : []) {
    accumulated = accumulated ? `${accumulated}/${part}` : part
    crumbs.push({ name: part, path: accumulated })
  }
  return crumbs
})

const entries = computed(() => {
  return searchResults.value?.entries ?? listing.value?.entries ?? []
})

const isSearching = computed(() => searchResults.value !== null)
const shareUrl = computed(() => session.value?.publicUrl ?? '')
const qrUrl = computed(() => shareUrl.value || window.location.origin)
const archiveHref = computed(() => withToken(shareApi.archiveUrl(currentPath.value)))
const canUpload = computed(() => session.value?.writeEnabled === true)

function handleLoadError(cause: unknown, feedback = error): void {
  if (cause instanceof ShareApiError && cause.isUnauthorized) {
    unauthorized.value = true
  }
  else {
    feedback.value = cause instanceof Error ? cause.message : String(cause)
  }
}

async function loadPath(path: string): Promise<void> {
  pathRequest?.abort()
  const controller = new AbortController()
  pathRequest = controller
  loading.value = true
  error.value = ''

  try {
    let nextListing: ShareDirectoryListing
    if (session.value?.singleFile) {
      const { entry } = await shareApi.file(path, controller.signal)
      nextListing = { path: '', parent: null, entries: [entry] }
    }
    else {
      nextListing = await shareApi.tree(path, controller.signal)
    }
    if (!controller.signal.aborted) {
      listing.value = nextListing
      currentPath.value = nextListing.path
    }
  }
  catch (cause) {
    if (!controller.signal.aborted) {
      handleLoadError(cause)
    }
  }
  finally {
    if (pathRequest === controller) {
      pathRequest = undefined
      loading.value = false
    }
  }
}

async function bootstrap(): Promise<void> {
  sessionRequest?.abort()
  pathRequest?.abort()
  const controller = new AbortController()
  sessionRequest = controller
  error.value = ''
  try {
    const info = await shareApi.session(controller.signal)
    if (!controller.signal.aborted) {
      session.value = info
      await loadPath('')
    }
  }
  catch (cause) {
    if (!controller.signal.aborted) {
      handleLoadError(cause)
    }
  }
  finally {
    if (sessionRequest === controller) {
      sessionRequest = undefined
    }
  }
}

async function navigate(path: string): Promise<void> {
  search.value = ''
  await loadPath(path)
}

async function openEntry(entry: ShareEntry): Promise<void> {
  if (entry.type === 'directory') {
    await navigate(entry.path)
    return
  }
  previewEntry.value = entry
}

async function submitToken(token: string): Promise<void> {
  setActiveToken(token)
  tokenError.value = ''
  unauthorized.value = false
  await bootstrap()
  if (unauthorized.value) {
    tokenError.value = 'That token was not accepted.'
  }
}

async function runSearch(term: string, signal: AbortSignal): Promise<void> {
  try {
    const results = await shareApi.search(term, signal)
    if (!signal.aborted) {
      searchResults.value = results
    }
  }
  catch (cause) {
    if (!signal.aborted) {
      handleLoadError(cause, searchError)
    }
  }
  finally {
    if (!signal.aborted) {
      searching.value = false
    }
  }
}

watch(search, (term, _previous, onCleanup) => {
  const query = term.trim()
  searchResults.value = null
  searchError.value = ''
  searching.value = Boolean(query)
  if (!query) {
    return
  }

  const controller = new AbortController()
  const timer = setTimeout(() => {
    void runSearch(query, controller.signal)
  }, 260)
  onCleanup(() => {
    clearTimeout(timer)
    controller.abort()
  })
}, { flush: 'sync' })

async function refresh(): Promise<void> {
  await loadPath(currentPath.value)
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing || unauthorized.value || qrOpen.value || helpOpen.value) {
    return
  }

  if (previewEntry.value || uploadOpen.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      previewEntry.value = null
      uploadOpen.value = false
    }
    return
  }

  const target = event.target
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat
    || (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select')))) {
    return
  }

  switch (event.key.toLowerCase()) {
    case '/':
      event.preventDefault()
      searchInput.value?.focus()
      break
    case 'q':
      event.preventDefault()
      qrOpen.value = true
      break
    case '?':
      event.preventDefault()
      helpOpen.value = true
      break
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  const fromLink = tokenFromLocation()
  if (fromLink) {
    setActiveToken(fromLink)
  }
  void bootstrap()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  sessionRequest?.abort()
  pathRequest?.abort()
})
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="topbar-tools" role="group" aria-label="Share tools">
        <img class="brand-mark topbar-brand" src="/icons/share/icon-128.png" alt="Flash Share" />
        <button
          class="btn icon"
          type="button"
          aria-label="Show QR code"
          aria-haspopup="dialog"
          title="Show QR code (Q)"
          @click="qrOpen = true"
        >
          <IconGlyph name="qr" :size="16" />
        </button>
        <button
          class="btn icon"
          type="button"
          aria-label="Help"
          aria-haspopup="dialog"
          title="Help and shortcuts (?)"
          @click="helpOpen = true"
        >
          <IconGlyph name="help" :size="16" />
        </button>
      </div>

      <label class="search">
        <IconGlyph name="search" :size="15" />
        <input ref="searchInput" v-model="search" type="search" aria-label="Search shared files" placeholder="Search all files in this share…" spellcheck="false">
        <kbd class="search-shortcut" aria-hidden="true">/</kbd>
        <button v-if="search" class="search-clear" type="button" aria-label="Clear search" @click="search = ''">
          <IconGlyph name="close" :size="13" />
        </button>
      </label>

      <div class="topbar-right">
        <span v-if="canUpload" class="badge write">
          <IconGlyph name="upload" :size="12" />
          <span class="badge-label">Upload on</span>
        </span>
        <span v-if="session?.authRequired" class="badge lock">
          <IconGlyph name="lock" :size="12" />
          <span class="badge-label">Protected</span>
        </span>
        <button
          v-if="shareUrl"
          class="share-link"
          type="button"
          aria-label="Copy the public link"
          title="Copy the public link"
          @click="copyLink(shareUrl)"
        >
          <IconGlyph class="share-link-globe" name="globe" :size="14" />
          <span class="share-link-url">{{ shareUrl }}</span>
          <span class="link-copy">
            <IconGlyph name="copy" :size="13" />
          </span>
        </button>
      </div>
    </header>

    <div class="workspace">
      <aside class="sidebar">
        <div class="sidebar-brand">
          <img class="brand-mark" src="/icons/share/icon-128.png" alt="" />
          <strong>Flash Share</strong>
        </div>

        <section class="side-card">
          <div class="share-hero">
            <span class="share-hero-icon">
              <IconGlyph :name="session?.singleFile ? 'file' : 'folder'" :size="19" />
            </span>
            <div>
              <strong :title="session?.rootName">{{ session?.rootName ?? '—' }}</strong>
              <span>{{ session?.singleFile ? 'Single file' : 'Folder' }}</span>
            </div>
          </div>

          <dl class="stat-list">
            <div>
              <dt>Files</dt>
              <dd>{{ session?.totals.files ?? 0 }}</dd>
            </div>
            <div>
              <dt>Folders</dt>
              <dd>{{ session?.totals.directories ?? 0 }}</dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd>{{ formatBytes(session?.totals.size ?? 0) }}</dd>
            </div>
            <div>
              <dt>Access</dt>
              <dd>{{ session?.authRequired ? 'Token' : 'Open' }}</dd>
            </div>
          </dl>
        </section>

        <section class="side-card">
          <h2 class="side-title">
            <IconGlyph name="download" :size="13" />
            Transfer
          </h2>
          <div class="side-actions">
            <a v-if="!session?.singleFile" class="btn" :href="archiveHref">
              <IconGlyph name="archive" :size="15" />
              Download as ZIP
            </a>
            <button v-if="canUpload" class="btn" type="button" @click="uploadOpen = true">
              <IconGlyph name="upload" :size="15" />
              Upload files
            </button>
            <button class="btn" type="button" @click="refresh">
              <IconGlyph name="refresh" :size="15" />
              Refresh
            </button>
          </div>
        </section>

        <p class="side-note">
          Anyone with the link can browse this share. Turn on a token or a named tunnel when the content is sensitive.
        </p>
      </aside>

      <main class="content">
        <div class="content-header">
          <nav class="breadcrumbs" aria-label="Breadcrumb">
            <template v-for="(crumb, index) in breadcrumbs" :key="crumb.path">
              <span v-if="index > 0" class="crumb-sep">
                <IconGlyph name="chevron-right" :size="13" />
              </span>
              <button
                class="crumb"
                :class="{ current: index === breadcrumbs.length - 1 }"
                type="button"
                @click="navigate(crumb.path)"
              >
                <IconGlyph v-if="index === 0" name="home" :size="13" />
                <span>{{ crumb.name }}</span>
              </button>
            </template>
          </nav>

          <div class="content-meta">
            <span v-if="searching">Searching…</span>
            <span v-else-if="isSearching">
              {{ entries.length }} matches<template v-if="searchResults?.truncated"> (partial)</template>
            </span>
            <span v-else>{{ entries.length }} items</span>
          </div>
        </div>

        <p v-if="searchError || error" class="error-banner">
          <IconGlyph name="alert-triangle" :size="15" />
          {{ searchError || error }}
        </p>

        <div v-if="loading" class="file-grid">
          <div v-for="index in 8" :key="index" class="skeleton" />
        </div>

        <div v-else-if="entries.length > 0" class="file-grid">
          <FileCard v-for="entry in entries" :key="entry.path" :entry="entry" @open="openEntry" />
        </div>

        <div v-else class="empty-state">
          <span class="empty-icon">
            <IconGlyph :name="isSearching ? 'search' : 'folder'" :size="22" />
          </span>
          <h2>{{ isSearching ? 'No matching files' : 'This folder is empty' }}</h2>
          <p>
            {{ isSearching
              ? 'Try another search term, or clear the search to browse the folder again.'
              : 'There is nothing to share here yet.' }}
          </p>
        </div>
      </main>
    </div>

    <PreviewModal v-if="previewEntry" :entry="previewEntry" @close="previewEntry = null" />
    <QrDialog v-if="qrOpen" :value="qrUrl" @close="qrOpen = false" />
    <HelpDialog v-if="helpOpen" @close="helpOpen = false" />
    <UploadPanel
      v-if="uploadOpen"
      :open="uploadOpen"
      :path="currentPath"
      @close="uploadOpen = false"
      @uploaded="refresh"
    />
    <TokenGate v-if="unauthorized" :error="tokenError" @submit="submitToken" />

    <AppToast />
  </div>
</template>
