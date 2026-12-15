<script setup lang="ts">
import type { ShareDirectoryListing, ShareEntry, ShareSessionInfo } from '@flash-share/types'
import { formatBytes } from '@flash-share/utils'
import { computed, onMounted, ref, watch } from 'vue'
import FileCard from './components/FileCard.vue'
import IconGlyph from './components/IconGlyph.vue'
import PreviewModal from './components/PreviewModal.vue'
import QrDialog from './components/QrDialog.vue'
import TokenGate from './components/TokenGate.vue'
import UploadPanel from './components/UploadPanel.vue'
import { shareApi, setActiveToken, ShareApiError, tokenFromLocation, withToken } from './lib/api'

const session = ref<ShareSessionInfo | null>(null)
const listing = ref<ShareDirectoryListing | null>(null)
const currentPath = ref('')
const loading = ref(false)
const error = ref('')
const unauthorized = ref(false)
const tokenError = ref('')
const search = ref('')
const searchResults = ref<ShareEntry[] | null>(null)
const searching = ref(false)
const previewEntry = ref<ShareEntry | null>(null)
const qrOpen = ref(false)
const uploadOpen = ref(false)
const toast = ref('')

let toastTimer: ReturnType<typeof setTimeout> | undefined
let searchTimer: ReturnType<typeof setTimeout> | undefined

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
  if (searchResults.value) {
    return searchResults.value
  }
  return listing.value?.entries ?? []
})

const isSearching = computed(() => searchResults.value !== null)
const shareUrl = computed(() => session.value?.publicUrl ?? '')
const archiveHref = computed(() => withToken(shareApi.archiveUrl(currentPath.value)))
const canUpload = computed(() => session.value?.writeEnabled === true)

function showToast(message: string): void {
  toast.value = message
  if (toastTimer) {
    clearTimeout(toastTimer)
  }
  toastTimer = setTimeout(() => {
    toast.value = ''
  }, 2400)
}

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

async function loadPath(path: string): Promise<void> {
  loading.value = true
  error.value = ''

  try {
    if (session.value?.singleFile) {
      const info = await shareApi.file(path)
      listing.value = { path: '', parent: null, entries: [info.entry] }
    }
    else {
      listing.value = await shareApi.tree(path)
    }
    currentPath.value = path
  }
  catch (cause) {
    if (cause instanceof ShareApiError && cause.isUnauthorized) {
      unauthorized.value = true
    }
    else {
      error.value = describeError(cause)
    }
  }
  finally {
    loading.value = false
  }
}

async function bootstrap(): Promise<void> {
  error.value = ''
  try {
    session.value = await shareApi.session()
    await loadPath('')
  }
  catch (cause) {
    if (cause instanceof ShareApiError && cause.isUnauthorized) {
      unauthorized.value = true
    }
    else {
      error.value = describeError(cause)
    }
  }
}

async function openEntry(entry: ShareEntry): Promise<void> {
  if (entry.type === 'directory') {
    searchResults.value = null
    search.value = ''
    await loadPath(entry.path)
    return
  }
  previewEntry.value = entry
}

async function copyShareLink(): Promise<void> {
  if (!shareUrl.value) {
    showToast('No public link is available yet')
    return
  }
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    showToast('Link copied to clipboard')
  }
  catch {
    showToast('Could not access the clipboard')
  }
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

async function runSearch(term: string): Promise<void> {
  const needle = term.trim().toLowerCase()
  if (!needle) {
    searchResults.value = null
    searching.value = false
    return
  }

  searching.value = true
  const matches: ShareEntry[] = []
  const queue: string[] = ['']
  let visited = 0

  while (queue.length > 0 && visited < 4000) {
    const path = queue.shift() ?? ''
    let current: ShareDirectoryListing
    try {
      current = await shareApi.tree(path)
    }
    catch {
      continue
    }

    visited += current.entries.length
    for (const entry of current.entries) {
      if (entry.name.toLowerCase().includes(needle)) {
        matches.push(entry)
      }
      if (entry.type === 'directory') {
        queue.push(entry.path)
      }
    }
  }

  searchResults.value = matches
  searching.value = false
}

watch(search, (term) => {
  if (searchTimer) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    void runSearch(term)
  }, 260)
})

async function refresh(): Promise<void> {
  await loadPath(currentPath.value)
}

onMounted(() => {
  const fromLink = tokenFromLocation()
  if (fromLink) {
    setActiveToken(fromLink)
  }
  void bootstrap()
})
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <img class="brand-mark" src="/icons/share/icon-128.png" alt="" aria-hidden="true" />
        <span class="brand-text">
          <strong>Flash Share</strong>
          <span :title="session?.rootName">{{ session?.rootName ?? 'Loading…' }}</span>
        </span>
      </div>

      <div class="topbar-center">
        <label class="search">
          <IconGlyph name="search" :size="15" />
          <input v-model="search" type="search" placeholder="Search all files in this share…" spellcheck="false">
          <button v-if="search" class="search-clear" type="button" aria-label="Clear search" @click="search = ''">
            <IconGlyph name="close" :size="13" />
          </button>
        </label>
      </div>

      <div class="topbar-right">
        <span v-if="canUpload" class="badge write">
          <IconGlyph name="upload" :size="12" />
          Upload on
        </span>
        <span v-if="session?.authRequired" class="badge lock">
          <IconGlyph name="lock" :size="12" />
          Protected
        </span>
        <button
          v-if="shareUrl"
          class="share-link"
          type="button"
          title="Copy the public link"
          @click="copyShareLink"
        >
          <IconGlyph name="globe" :size="14" />
          <span>{{ shareUrl }}</span>
          <span class="link-copy">
            <IconGlyph name="copy" :size="13" />
          </span>
        </button>
        <button
          class="btn icon"
          type="button"
          :disabled="!shareUrl"
          aria-label="Show QR code"
          @click="qrOpen = true"
        >
          <IconGlyph name="qr" :size="16" />
        </button>
      </div>
    </header>

    <div class="workspace">
      <aside class="sidebar">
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
                @click="loadPath(crumb.path)"
              >
                <IconGlyph v-if="index === 0" name="home" :size="13" />
                <span>{{ crumb.name }}</span>
              </button>
            </template>
          </nav>

          <div class="content-meta">
            <span v-if="searching">Searching…</span>
            <span v-else-if="isSearching">{{ entries.length }} matches</span>
            <span v-else>{{ entries.length }} items</span>
          </div>
        </div>

        <p v-if="error" class="error-banner">
          <IconGlyph name="alert-triangle" :size="15" />
          {{ error }}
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
    <QrDialog v-if="qrOpen" :open="qrOpen" :value="shareUrl" @close="qrOpen = false" />
    <UploadPanel
      v-if="uploadOpen"
      :open="uploadOpen"
      :path="currentPath"
      @close="uploadOpen = false"
      @uploaded="refresh"
    />
    <TokenGate v-if="unauthorized" :error="tokenError" @submit="submitToken" />

    <Transition name="toast">
      <div v-if="toast" class="toast">
        <IconGlyph name="check" :size="14" />
        {{ toast }}
      </div>
    </Transition>
  </div>
</template>
