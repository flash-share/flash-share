import { shallowRef } from 'vue'

type ToastType = 'success' | 'error'

export const toast = shallowRef<{ message: string, type: ToastType }>()
export const toastTarget = shallowRef<HTMLDialogElement>()

export function showToast(message: string, type: ToastType = 'success'): void {
  toast.value = { message, type }
}
