<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { toastTarget } from '../lib/toast'

defineProps<{ label: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()

onMounted(() => {
  dialog.value?.showModal()
  // Native modals cover the rest of the page and make it inert.
  toastTarget.value = dialog.value
})
onBeforeUnmount(() => {
  toastTarget.value = undefined
  dialog.value?.close()
})
</script>

<template>
  <dialog ref="dialog" class="tool-dialog" :aria-label="label" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="tool-dialog-content">
      <slot />
    </div>
  </dialog>
</template>
