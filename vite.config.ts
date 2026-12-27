import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'
import { defineConfig } from 'vite'

/** 日本語のPDFを正しく表示するための文字の対応表を、アプリと一緒に置く。 */
const pdfAssets = {
  name: 'pdf-assets',
  closeBundle() {
    for (const d of ['cmaps', 'standard_fonts', 'wasm']) {
      cpSync(`node_modules/pdfjs-dist/${d}`, `dist/pdf/${d}`, { recursive: true })
    }
  },
}

export default defineConfig({
  plugins: [react(), pdfAssets],
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0])
