<script setup lang="ts">
import type { ShareEntry } from '@flash-share/types'
import { formatBytes, formatRelativeTime } from '@flash-share/utils'
import { computed } from 'vue'
import IconGlyph from './IconGlyph.vue'

const props = defineProps<{
  entry: ShareEntry
}>()

const emit = defineEmits<{
  open: [entry: ShareEntry]
}>()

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

const isDirectory = computed(() => props.entry.type === 'directory')
const iconName = computed(() => (isDirectory.value ? 'folder' : (ICON_BY_KIND[props.entry.previewKind] ?? 'file')))
const iconTone = computed(() => (isDirectory.value ? 'folder' : (TONE_BY_KIND[props.entry.previewKind] ?? '')))
const meta = computed(() => (isDirectory.value ? 'Folder' : formatBytes(props.entry.size)))
const time = computed(() => formatRelativeTime(props.entry.modifiedAt))
</script>

<template>
  <button class="file-card" type="button" @click="emit('open', entry)">
    <span class="file-icon" :class="iconTone">
      <IconGlyph :name="iconName" :size="19" />
    </span>
    <span class="file-info">
      <span class="file-name" :title="entry.name">{{ entry.name }}</span>
      <span class="file-sub">
        <em>{{ meta }}</em>
        <i class="dot" />
        <em>{{ time }}</em>
      </span>
    </span>
  </button>
</template>
