<script setup lang="ts">
import IconGlyph from './IconGlyph.vue'
import ToolDialog from './ToolDialog.vue'

const emit = defineEmits<{ close: [] }>()

const shortcuts = [
  { label: 'Focus search', key: '/' },
  { label: 'Open the QR code', key: 'Q' },
  { label: 'Open help', key: '?' },
  { label: 'Close the active dialog', key: 'Esc' },
  { label: 'Copy the link in the QR dialog', key: 'Ctrl or ⌘ + C' },
]
</script>

<template>
  <ToolDialog label="Flash Share help" @close="emit('close')">
    <header class="modal-header">
      <div class="modal-title">
        <span class="file-icon tool-dialog-icon">
          <IconGlyph name="help" :size="17" />
        </span>
        <strong>Flash Share help</strong>
      </div>
      <div class="modal-actions">
        <button class="btn icon" type="button" aria-label="Close help" autofocus @click="emit('close')">
          <IconGlyph name="close" :size="16" />
        </button>
      </div>
    </header>

    <div class="help-body tool-dialog-body">
      <section>
        <h2>Browse and share files</h2>
        <p>Open a file to preview or download it. On desktop, use the sidebar to download the current folder as a ZIP or upload files when allowed.</p>
        <p>Use the QR code to open the share on another device. For a protected share, have the access token ready.</p>
      </section>
      <section>
        <h2>Keyboard shortcuts</h2>
        <dl class="shortcut-list">
          <div v-for="shortcut in shortcuts" :key="shortcut.key" class="shortcut-row">
            <dt>{{ shortcut.label }}</dt>
            <dd><kbd>{{ shortcut.key }}</kbd></dd>
          </div>
        </dl>
      </section>
    </div>
  </ToolDialog>
</template>
