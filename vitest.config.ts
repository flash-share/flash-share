import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@flash-share/types': resolve(root, 'packages/types/src/index.ts'),
      // The more specific alias must come first, Vite matches aliases by prefix.
      '@flash-share/utils/node': resolve(root, 'packages/utils/src/node.ts'),
      '@flash-share/utils': resolve(root, 'packages/utils/src/index.ts'),
      '@flash-share/config/constants': resolve(root, 'packages/config/src/constants.ts'),
      '@flash-share/config': resolve(root, 'packages/config/src/index.ts'),
      '@flash-share/server': resolve(root, 'packages/server/src/index.ts'),
      '@flash-share/core': resolve(root, 'packages/core/src/index.ts'),
      '@flash-share/cli': resolve(root, 'packages/cli/src/index.ts'),
      'flash-share': resolve(root, 'packages/flash-share/src/index.ts'),
    },
  },
})
