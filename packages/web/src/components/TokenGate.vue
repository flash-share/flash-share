<script setup lang="ts">
import { ref } from 'vue'
import IconGlyph from './IconGlyph.vue'

defineProps<{
  error?: string
}>()

const emit = defineEmits<{
  submit: [token: string]
}>()

const token = ref('')

function submit(): void {
  const value = token.value.trim()
  if (value) {
    emit('submit', value)
  }
}
</script>

<template>
  <div class="gate">
    <form class="gate-card" @submit.prevent="submit">
      <span class="gate-mark">
        <IconGlyph name="lock" :size="22" />
      </span>
      <h2>This share is protected</h2>
      <p>Enter the access token that the person who started the share gave you.</p>
      <div class="gate-form">
        <input v-model="token" type="password" placeholder="Access token" autocomplete="off" autofocus>
        <button class="btn primary" type="submit">Unlock</button>
      </div>
      <p v-if="error" class="gate-error">{{ error }}</p>
    </form>
  </div>
</template>
