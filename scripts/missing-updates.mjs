// Lists server features that no entry in src/updates links to yet.
// Usage: pnpm updates [since], where since defaults to the day of the newest entry.
import { readdir, readFile } from 'node:fs/promises'

const folder = new URL('../src/updates/', import.meta.url)
const files = (await readdir(folder)).sort()
const written = (await Promise.all(files.map(file => readFile(new URL(file, folder), 'utf8')))).join('\n')
const since = process.argv[2] ?? files.at(-1).replace('.yaml', '')

for (let page = 1; ; page++) {
  const response = await fetch(`https://api.github.com/repos/glowberry-mc/glowberry/commits?since=${since}T00:00:00Z&per_page=100&page=${page}`)
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const commits = await response.json()
  for (const { sha, commit } of commits) {
    const [title] = commit.message.split('\n')
    if (/^(feat|perf)\b/.test(title) && !written.includes(sha.slice(0, 8))) {
      console.log(commit.committer.date.slice(0, 10), sha.slice(0, 8), title)
    }
  }
  if (commits.length < 100) break
}
