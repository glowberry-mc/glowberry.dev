// Match the isolation headers in public/_headers for local development and static previews.
function install(server) {
  server.middlewares.use((req, res, next) => {
    const path = req.url?.split('?')[0] ?? ''
    const demo = path === '/demo' || path.startsWith('/demo/')
    if (demo) res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    if (demo || path.startsWith('/demo-assets/') || path.startsWith('/src/demo/')) {
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    }
    next()
  })
}

export default { name: 'demo-isolation', configureServer: install, configurePreviewServer: install }
