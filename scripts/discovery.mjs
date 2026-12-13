import { readFile, writeFile } from 'node:fs/promises'
import domino from '@mixmark-io/domino'
import TurndownService from 'turndown'

const markdown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' })
markdown.addRule('links', {
  filter: 'a',
  replacement(content, node) {
    const link = `[${content.replace(/\s+/g, ' ').trim()}](${node.getAttribute('href')})`
    return node.closest('.sources') ? `\n- ${link}\n` : link
  },
})
markdown.addRule('table', {
  filter: 'table',
  replacement(_, table) {
    const rows = Array.from(table.querySelectorAll('tr'), row =>
      '| ' + Array.from(row.querySelectorAll('th, td'), cell => cell.textContent).join(' | ') + ' |')
    rows.splice(1, 0, '|' + ' --- |'.repeat(table.querySelectorAll('th').length))
    return '\n\n' + rows.join('\n') + '\n\n'
  },
})

function pageMarkdown(main, url) {
  // Keep the hidden parity sections, but omit interactive controls and artwork.
  const omit = [
    'nav', 'script', 'style', 'svg', 'button', 'select', 'img', 'canvas', 'h1',
    '.atlas', '.rail', '.scene', '.readings', '.terrain', '.caption', '.art', '.experiment', '.scale',
  ]
  for (const node of main.querySelectorAll(omit.join(','))) {
    node.remove()
  }
  for (const link of main.querySelectorAll('a[href]')) {
    link.href = new URL(link.getAttribute('href'), url).href
    link.before(' ')
    link.after(' ')
  }
  for (const node of main.querySelectorAll('samp, span, small, code')) {
    if (node.matches('samp')) node.before(' ')
    if (!node.closest('pre')) node.after(' ')
  }
  for (const section of main.querySelectorAll('[data-check]')) {
    const name = section.getAttribute('data-check')
    section.insertAdjacentHTML('afterbegin', `<h2>${name[0].toUpperCase() + name.slice(1)}</h2>`)
  }
  for (const feature of main.querySelectorAll('article[data-status]')) {
    feature.querySelector('h3').textContent += ' · ' + feature.getAttribute('data-status')
    feature.querySelector('samp').remove()
  }
  return markdown.turndown(main)
}

export async function writeDiscovery({ dir, pages }, site) {
  const urls = pages.map(({ pathname }) => new URL(pathname, site).href).sort()
  const entries = urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n')
  await writeFile(new URL('sitemap.xml', dir), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`)
  await writeFile(new URL('robots.txt', dir), `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`)

  const links = []
  for (const url of urls) {
    const folder = new URL('.' + new URL(url).pathname, dir)
    const document = domino.createDocument(await readFile(new URL('index.html', folder), 'utf8'))
    const description = document.querySelector('meta[name="description"]').content
    const title = document.title
    const main = document.querySelector('main')
    const body = pageMarkdown(main.querySelector('[data-markdown]') ?? main, url)
    await writeFile(new URL('index.md', folder), `# ${title}\n\n[Original page](${url})\n\n${description}\n\n${body}\n`)
    links.push(`- [${title}](${url}index.md): ${description}`)
  }
  await writeFile(new URL('llms.txt', dir), `# Glowberry

> Glowberry is an MIT-licensed Minecraft Java Edition server written in Rust. It is in early development. Test on a copy of your world.

## Guides and reference

${links.join('\n')}

## Project

- [Documentation](https://docs.glowberry.dev/)
- [Source code](https://github.com/Glowberry-MC/glowberry)
`)
}
