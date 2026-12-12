import isolation from './demo-headers.mjs'
import { defineConfig } from 'astro/config'

export default defineConfig({
  vite: { plugins: [isolation] },
  build: { assets: 'demo-assets' },
  devToolbar: { enabled: false },
  server: { host: '127.0.0.1' },
})
