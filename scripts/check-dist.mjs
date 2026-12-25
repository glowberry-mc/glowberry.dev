import { hash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// Only replace these digests after reviewing the rebuilt modules for embedded content.
const modules = new Map([
  ['demo/light.wasm', 'a43f94ae03995f31a77d80d1db57ff533cb618f6fc5d2a30b1b8524935a4e958'],
  ['demo/redstone.wasm', '1a51bc5ef52dc7e6b64b85444fee1411a7ff0557273cc50832b6432d38fd7aef'],
  ['demo/server-threaded.wasm', '516502ec5cef8548a645e978f49dbfea1630d0188e7f0af95a4611630f7faf96'],
  ['demo/server.wasm', '92065302285c38c1440cc7d254f53fed1495f23c3dca0c92ded8e0896a8eb59d'],
])

const files = new Set([
  '_headers', 'robots.txt', 'llms.txt', 'sitemap.xml', 'index.html', 'demo/index.html', 'extensions/index.html',
  'parity/index.html', 'performance/index.html', 'start/index.html',
  'status/index.html', 'status/gaps/index.html', 'updates/index.html',
  'demo/glowberry.svg', 'demo/texture.svg', 'demo/server.properties',
  'demo/inter-400.woff2', 'demo/inter-600.woff2', 'demo/inter-OFL.txt',
  'demo/jetbrains-mono-400.woff2', 'demo/jetbrainsmono-OFL.txt',
  ...modules.keys(),
])

for (const path of files) {
  if (path.endsWith('.html')) files.add(path.replace(/\.html$/, '.md'))
}

// Only the hash may vary in a generated asset name.
const assets = [
  /^(Site|demo|index|parity|performance)\.[\w-]{8}\.css$/,
  /^(caves|overworld)\.[\w-]{8}\.svg$/,
  /^(server|terrain)\.worker-[\w-]{8}\.js$/,
  /^(scenes|view|(demo|extensions|index|parity)\.astro_astro_type_script_index_0_lang)\.[\w-]{8}\.js$/,
]

const directories = new Set(['demo-assets'])
for (const file of files) {
  const slash = file.lastIndexOf('/')
  if (slash !== -1) directories.add(file.slice(0, slash))
}

export async function checkDist({ dir }) {
  const root = fileURLToPath(dir)
  const unexpected = []
  const grain = '0dfae02a05f42af078f9ef98d95a5248834852db6eee7915438d58d0cfc36d05'
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const path = relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')
    if (entry.isDirectory() && directories.has(path)) continue
    if (entry.isFile()) {
      if (files.has(path)) continue
      if (/^demo-assets\/grain\.[\w-]{8}\.png$/.test(path) &&
          hash('sha256', await readFile(join(root, path)), 'hex') === grain) continue
      if (path.startsWith('demo-assets/') && assets.some(pattern => pattern.test(entry.name))) continue
    }
    unexpected.push(path)
  }
  if (unexpected.length) throw new Error('Unexpected production output in dist\n' + unexpected.sort().join('\n'))

  for (const [path, digest] of modules) {
    const bytes = await readFile(join(root, path))
    if (hash('sha256', bytes, 'hex') !== digest) throw new Error('Unreviewed WebAssembly module: ' + path)
  }
}
