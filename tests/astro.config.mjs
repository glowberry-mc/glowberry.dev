import { defineConfig } from 'astro/config'

export default defineConfig({
  srcDir: './tests/fixture',
  publicDir: './tests/public',
  outDir: './dist-test',
})
