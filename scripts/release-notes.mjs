import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function releaseNotes(changelog, tag) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith(`## [${tag.replace(/^v/, '')}]`));
  if (start < 0) return '';
  const length = lines.slice(start + 1).findIndex(line => /^## |^\[[^\]]+\]: /.test(line));
  const section = lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join('\n');
  // GitHub shows every newline in a release as a line break, so join wrapped lines.
  return section.replace(/([^\n])\n(?!\n|\s*[-#>|]|\s*\d+\. )\s*/g, '$1 ').trim();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME ?? '';
  const notes = releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), tag);
  if (!notes) {
    console.error(`CHANGELOG.md has no entries for ${tag}`);
    process.exit(1);
  }
  console.log(notes);
}
