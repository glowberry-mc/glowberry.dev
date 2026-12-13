import { writeDiscovery } from './scripts/discovery.mjs'
import { checkDist } from './scripts/check-dist.mjs'
import isolation from './demo-headers.mjs'
import { defineConfig } from 'astro/config'

const site = 'https://glowberry.dev'

export default defineConfig({
  site,
  integrations: [{
    name: 'site-output',
    hooks: {
      async 'astro:build:done'(output) {
        await writeDiscovery(output, site)
        await checkDist(output)
      },
    },
  }],
  vite: { plugins: [isolation] },
  build: { assets: 'demo-assets' },
  devToolbar: { enabled: false },
  server: { host: '127.0.0.1' },
})
