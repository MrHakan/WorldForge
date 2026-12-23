// Publishes a GitHub release for the version in package.json, once, with its notes from CHANGELOG.md.
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const log = await readFile(new URL('CHANGELOG.md', root), 'utf8');
const start = log.indexOf(`## ${version}`);
if (start < 0) throw new Error(`CHANGELOG.md has no entry for ${version}.`);
const [title, ...rest] = log.slice(start).split(/\n(?=## )/)[0].split('\n');
const notes = rest.join('\n').trim();
if (process.argv.includes('--dry-run')) {
  console.log(`${title}\n\n${notes}`);
  process.exit(0);
}

const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_TOKEN: token, GITHUB_REF: ref } = process.env;
if (!repo || !sha || !token || ref !== 'refs/heads/main') throw new Error('Releases are published by the workflow, from main.');
const api = `https://api.github.com/repos/${repo}/releases`;
const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
const tag = `v${version}`;
const found = await fetch(`${api}/tags/${tag}`, { headers });
if (found.ok) {
  console.log(`${tag} is already released.`);
  process.exit(0);
}
if (found.status !== 404) throw new Error(`Looking up ${tag} failed: HTTP ${found.status}`);
const made = await fetch(api, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ tag_name: tag, target_commitish: sha, name: title.replace(/^## /, 'WorldForge '), body: notes }) });
if (!made.ok) throw new Error(`Releasing ${tag} failed: HTTP ${made.status} ${await made.text()}`);
console.log((await made.json()).html_url);
