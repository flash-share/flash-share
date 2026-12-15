<script setup lang="ts">
import QRCode from 'qrcode'
import { nextTick, ref, watch } from 'vue'
import IconGlyph from './IconGlyph.vue'

const props = defineProps<{
  open: boolean
  value: string
}>()

const emit = defineEmits<{
  close: []
}>()

const dataUrl = ref('')
const error = ref('')

watch(
  () => [props.open, props.value] as const,
  async () => {
    if (!props.open || !props.value) {
      dataUrl.value = ''
      return
    }

    error.value = ''
    await nextTick()
    try {
      dataUrl.value = await QRCode.toDataURL(props.value, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0e1016',
          light: '#ffffff',
        },
      })
    }
    catch (cause) {
      dataUrl.value = ''
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" @click.self="emit('close')">
    <div class="modal-panel narrow">
      <header class="modal-header">
        <div class="modal-title">
          <span class="file-icon" style="color: var(--primary); background: var(--primary-soft)">
            <IconGlyph name="qr" :size="17" />
          </span>
          <div>
            <strong>Scan to open</strong>
            <span>Point a camera at the code to open this share</span>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn icon" type="button" aria-label="Close QR code" @click="emit('close')">
            <IconGlyph name="close" :size="16" />
          </button>
        </div>
      </header>

      <div class="qr-body">
        <div v-if="dataUrl" class="qr-frame">
          <img :src="dataUrl" alt="Share QR code" />
        </div>
        <p v-else class="empty-state">{{ error || 'Generating QR code…' }}</p>
        <code class="qr-value" :title="value">{{ value }}</code>
      </div>
    </div>
  </div>
</template>
