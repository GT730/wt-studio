import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()],
    // Keep the output unminified: esbuild's minifier on this build host intermittently
    // fails to delete its 1 MB Windows temp chunk ("Access is denied") after transpiling.
    build: { minify: false, target: 'esnext' }
  }
})
