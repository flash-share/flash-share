<script setup lang="ts">
import { watch } from 'vue'
import { toast, toastTarget } from '../lib/toast'
import IconGlyph from './IconGlyph.vue'

watch(toast, (current, _previous, onCleanup) => {
  if (current) {
    const timer = setTimeout(() => {
      toast.value = undefined
    }, 2400)
    onCleanup(() => clearTimeout(timer))
  }
})
</script>

<template>
  <Teleport :to="toastTarget ?? 'body'">
    <Transition name="toast">
      <div v-if="toast" class="toast" :class="toast.type" role="status">
        <IconGlyph :name="toast.type === 'success' ? 'check' : 'alert-triangle'" :size="16" />
        {{ toast.message }}
      </div>
    </Transition>
  </Teleport>
</template>
