// Saves the server's merged feat, fix and perf pull requests for the updates page.
// Titles are read afresh each time, so a retitled pull request corrects itself.
import { writeFile } from 'node:fs/promises'

const token = process.env.GITHUB_TOKEN
const merged = []

for (let page = 1; ; page++) {
  const response = await fetch(`https://api.github.com/repos/glowberry-mc/glowberry/pulls?state=closed&base=main&per_page=100&page=${page}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const pulls = await response.json()
  for (const { number, title, merged_at } of pulls) {
    if (merged_at && /^(feat|fix|perf)\b/.test(title)) merged.push({ id: String(number), date: merged_at.slice(0, 10), title })
  }
  if (pulls.length < 100) break
}

if (!merged.length) throw new Error('GitHub returned no merged pull requests')
merged.sort((a, b) => b.id - a.id)
await writeFile(new URL('../src/pull-requests.json', import.meta.url), `[\n${merged.map(pull => `  ${JSON.stringify(pull)}`).join(',\n')}\n]\n`)
