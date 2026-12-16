<script setup lang="ts">
import type { ShareEntry } from '@flash-share/types'
import { formatBytes, formatDateTime } from '@flash-share/utils'
import { computed, ref, watch } from 'vue'
import { shareApi, withToken } from '../lib/api'
import IconGlyph from './IconGlyph.vue'

const props = defineProps<{
  entry: ShareEntry
}>()

const emit = defineEmits<{
  close: []
}>()

const preview = ref<{ html: string, truncated: boolean } | null>(null)
const loading = ref(false)
const error = ref('')

const kind = computed(() => props.entry.previewKind)

const downloadHref = computed(() => withToken(shareApi.downloadUrl(props.entry.path)))
const rawHref = computed(() => withToken(shareApi.rawUrl(props.entry.path)))

const ICON_BY_KIND: Record<string, string> = {
  image: 'image',
  code: 'file-code',
  text: 'file-text',
  markdown: 'markdown',
  pdf: 'file-pdf',
  audio: 'music',
  video: 'film',
  archive: 'archive',
  none: 'file',
}

const TONE_BY_KIND: Record<string, string> = {
  image: 'image',
  code: 'code',
  text: 'code',
  markdown: 'markdown',
  pdf: 'pdf',
  audio: 'media',
  video: 'media',
  archive: 'archive',
  none: '',
}

watch(
  () => props.entry,
  async (entry, _previous, onCleanup) => {
    preview.value = null
    error.value = ''

    const kind = entry.previewKind
    if (kind !== 'code' && kind !== 'text' && kind !== 'markdown') {
      loading.value = false
      return
    }

    const controller = new AbortController()
    onCleanup(() => controller.abort())
    loading.value = true
    try {
      const renderer = kind === 'markdown'
        ? import('../lib/markdown').then(module => module.renderMarkdown)
        : import('../lib/highlight').then(module => module.highlightCode)
      const [payload, render] = await Promise.all([
        shareApi.content(entry.path, controller.signal),
        renderer,
      ])
      if (!controller.signal.aborted) {
        preview.value = {
          html: render(payload.content, entry.extension),
          truncated: payload.truncated,
        }
      }
    }
    catch (cause) {
      if (!controller.signal.aborted) {
        error.value = cause instanceof Error ? cause.message : String(cause)
      }
    }
    finally {
      if (!controller.signal.aborted) {
        loading.value = false
      }
    }
  },
  { immediate: true },
)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    emit('close')
  }
}
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" @click.self="emit('close')" @keydown="onKeydown">
    <div class="modal-panel">
      <header class="modal-header">
        <div class="modal-title">
          <span class="file-icon" :class="TONE_BY_KIND[entry.previewKind] ?? ''">
            <IconGlyph :name="ICON_BY_KIND[entry.previewKind] ?? 'file'" :size="17" />
          </span>
          <div>
            <strong :title="entry.name">{{ entry.name }}</strong>
            <span>{{ formatBytes(entry.size) }} · {{ formatDateTime(entry.modifiedAt) }}</span>
          </div>
        </div>
        <div class="modal-actions">
          <a class="btn" :href="downloadHref" download>
            <IconGlyph name="download" :size="15" />
            Download
          </a>
          <button class="btn icon" type="button" aria-label="Close preview" @click="emit('close')">
            <IconGlyph name="close" :size="16" />
          </button>
        </div>
      </header>

      <div class="modal-body">
        <div v-if="kind === 'image'" class="preview-stage">
          <img class="preview-image" :src="rawHref" :alt="entry.name" />
        </div>

        <div v-else-if="kind === 'video'" class="preview-stage">
          <video class="preview-video" :src="rawHref" controls preload="metadata" />
        </div>

        <div v-else-if="kind === 'audio'" class="preview-audio">
          <audio :src="rawHref" controls preload="metadata" />
        </div>

        <div v-else-if="kind === 'pdf'" class="preview-stage">
          <iframe class="preview-frame" :src="rawHref" :title="entry.name" />
        </div>

        <div v-else-if="kind === 'markdown'" class="preview-stage" style="align-items: start">
          <article v-if="preview" class="preview-markdown" v-html="preview.html" />
          <p v-else-if="loading" class="empty-state">Loading preview…</p>
          <p v-else class="empty-state">{{ error || 'This file cannot be previewed.' }}</p>
        </div>

        <div v-else-if="kind === 'code' || kind === 'text'" class="preview-stage" style="align-items: stretch; padding: 0">
          <pre v-if="preview" class="preview-code"><code v-html="preview.html" /></pre>
          <p v-else-if="loading" class="empty-state">Loading preview…</p>
          <p v-else class="empty-state">{{ error || 'This file cannot be previewed.' }}</p>
        </div>

        <div v-else class="preview-none">
          <span class="empty-icon">
            <IconGlyph name="download" :size="22" />
          </span>
          <h3>No inline preview</h3>
          <p>This file type is not shown in the browser. Download it to open it with a local application.</p>
          <a class="btn primary" :href="downloadHref" download>
            <IconGlyph name="download" :size="15" />
            Download {{ entry.name }}
          </a>
        </div>
      </div>

      <footer class="modal-footer">
        <code :title="entry.path">{{ entry.path }}</code>
        <span v-if="preview?.truncated">Preview truncated</span>
        <span v-else>{{ entry.mimeType }}</span>
      </footer>
    </div>
  </div>
</template>
