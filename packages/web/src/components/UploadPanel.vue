<script setup lang="ts">
import { ref } from 'vue'
import { shareApi } from '../lib/api'
import { formatBytes } from '@flash-share/utils'
import IconGlyph from './IconGlyph.vue'

const props = defineProps<{
  open: boolean
  path: string
}>()

const emit = defineEmits<{
  close: []
  uploaded: []
}>()

const dragging = ref(false)
const busy = ref(false)
const error = ref('')
const results = ref<{ name: string, size: number, ok: boolean, message?: string }[]>([])
const input = ref<HTMLInputElement | null>(null)

async function send(files: File[]): Promise<void> {
  if (files.length === 0) {
    return
  }

  busy.value = true
  error.value = ''
  results.value = []

  try {
    const uploaded = await shareApi.upload(props.path, files)
    results.value = uploaded.map(item => ({ name: item.name, size: item.size, ok: true }))
    emit('uploaded')
  }
  catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    results.value = files.map(file => ({
      name: file.name,
      size: file.size,
      ok: false,
      message: error.value,
    }))
  }
  finally {
    busy.value = false
  }
}

function onPick(event: Event): void {
  const target = event.target as HTMLInputElement
  void send(Array.from(target.files ?? []))
  target.value = ''
}

function onDrop(event: DragEvent): void {
  dragging.value = false
  void send(Array.from(event.dataTransfer?.files ?? []))
}
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" @click.self="emit('close')">
    <div class="modal-panel narrow">
      <header class="modal-header">
        <div class="modal-title">
          <span class="file-icon" style="color: var(--success); background: rgb(95 211 160 / 12%)">
            <IconGlyph name="upload" :size="17" />
          </span>
          <div>
            <strong>Upload to this share</strong>
            <span>Files are written into {{ path || 'the share root' }}</span>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn icon" type="button" aria-label="Close upload panel" @click="emit('close')">
            <IconGlyph name="close" :size="16" />
          </button>
        </div>
      </header>

      <div class="qr-body" style="align-items: stretch">
        <button
          class="dropzone"
          :class="{ active: dragging }"
          type="button"
          @click="input?.click()"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <IconGlyph name="upload" :size="22" />
          <strong>{{ busy ? 'Uploading…' : 'Drop files here or click to choose' }}</strong>
          <p>Existing files are never overwritten.</p>
        </button>

        <input ref="input" type="file" multiple hidden @change="onPick" />

        <ul v-if="results.length" class="upload-list">
          <li v-for="result in results" :key="result.name">
            <IconGlyph :name="result.ok ? 'check' : 'alert-triangle'" :size="14" :class="result.ok ? 'upload-ok' : 'upload-fail'" />
            <em :title="result.name">{{ result.name }}</em>
            <span class="mono" style="color: var(--faint); font-size: 11px">{{ formatBytes(result.size) }}</span>
          </li>
        </ul>

        <p v-if="error" class="gate-error">{{ error }}</p>
      </div>
    </div>
  </div>
</template>
