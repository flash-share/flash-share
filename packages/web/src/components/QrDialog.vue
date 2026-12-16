<script setup lang="ts">
import QRCode from 'qrcode'
import { computed, ref, watch } from 'vue'
import { copyLink } from '../lib/clipboard'
import { showToast } from '../lib/toast'
import IconGlyph from './IconGlyph.vue'
import ToolDialog from './ToolDialog.vue'

const props = defineProps<{
  value: string
}>()

const emit = defineEmits<{
  close: []
}>()

const dataUrl = ref('')
const addressLink = ref<HTMLAnchorElement>()
const failed = ref(false)
const isLocalAddress = computed(() => {
  const hostname = new URL(props.value).hostname
  return ['localhost', '0.0.0.0', '[::1]'].includes(hostname) || /^127\.\d+\.\d+\.\d+$/.test(hostname)
})

watch(
  () => props.value,
  async (value, _previous, onCleanup) => {
    dataUrl.value = ''
    failed.value = false
    let active = true
    onCleanup(() => { active = false })
    try {
      const image = await QRCode.toDataURL(value, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0e1016',
          light: '#ffffff',
        },
      })
      if (active) {
        dataUrl.value = image
      }
    }
    catch {
      if (active) {
        failed.value = true
        showToast('Could not generate the QR code', 'error')
      }
    }
  },
  { immediate: true },
)

function copyAddress(): void {
  void copyLink(props.value, addressLink.value)
}

function handleCopyShortcut(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing || event.key.toLowerCase() !== 'c'
    || (!event.ctrlKey && !event.metaKey) || event.shiftKey || event.altKey
    || window.getSelection()?.toString()) {
    return
  }

  event.preventDefault()
  copyAddress()
}
</script>

<template>
  <ToolDialog label="Share QR code" @close="emit('close')" @keydown="handleCopyShortcut">
    <header class="modal-header">
      <div class="modal-title">
        <span class="file-icon tool-dialog-icon">
          <IconGlyph name="qr" :size="17" />
        </span>
        <strong>Share QR code</strong>
      </div>
      <div class="modal-actions">
        <button class="btn icon" type="button" aria-label="Close QR code" autofocus @click="emit('close')">
          <IconGlyph name="close" :size="16" />
        </button>
      </div>
    </header>

    <div class="qr-body tool-dialog-body">
      <p v-if="isLocalAddress" class="dialog-note">
        This address works on the host only. To scan from another device, open a LAN or public address first.
      </p>
      <p v-else class="dialog-note">Scan the code with another device to open this share.</p>
      <div class="qr-frame" :aria-busy="!dataUrl && !failed">
        <img v-if="dataUrl" :src="dataUrl" alt="Share QR code" />
        <span v-else-if="failed">QR code unavailable</span>
      </div>
      <div class="qr-address">
        <a ref="addressLink" :href="value" :title="value" target="_blank" rel="noopener noreferrer">{{ value }}</a>
        <button class="btn ghost icon" type="button" aria-label="Copy link" title="Copy link" @click="copyAddress">
          <IconGlyph name="copy" :size="16" />
        </button>
      </div>
    </div>
  </ToolDialog>
</template>
