// Writes THIRD_PARTY_NOTICES.txt and fails on a license outside the allow list.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'THIRD_PARTY_NOTICES.txt');

export const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BSL-1.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'Unicode-3.0',
  'Unicode-DFS-2016',
  'Unlicense',
  'Zlib',
]);

// The same file goes into every download, so it lists the crates of each released platform.
export const TARGETS = ['x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu'];

const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright|unlicense)([-._].*)?$/i;

function tokenize(expression) {
  return expression.replace(/\s*\/\s*/g, ' OR ').match(/\(|\)|[^\s()]+/g) ?? [];
}

// Returns true when the SPDX expression can be satisfied with allowed licenses.
export function isAllowed(expression) {
  if (!expression) return false;
  const tokens = tokenize(expression);
  let position = 0;
  const primary = () => {
    const token = tokens[position++];
    if (token === '(') {
      const value = or();
      position++;
      return value;
    }
    const exception = tokens[position] === 'WITH' ? ((position += 2), true) : false;
    return ALLOWED.has(token) && (!exception || token === 'Apache-2.0');
  };
  const and = () => {
    let value = primary();
    while (tokens[position] === 'AND') {
      position++;
      value = primary() && value;
    }
    return value;
  };
  const or = () => {
    let value = and();
    while (tokens[position] === 'OR') {
      position++;
      value = and() || value;
    }
    return value;
  };
  const result = or();
  return result && position === tokens.length;
}

function licenseTexts(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && LICENSE_FILE.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(entry => readFileSync(join(directory, entry.name), 'utf8').replace(/\r\n/g, '\n').trim());
}

function rustPackages(target) {
  const metadata = JSON.parse(
    execFileSync(
      'cargo',
      [
        'metadata',
        '--format-version',
        '1',
        '--filter-platform',
        target,
        '--manifest-path',
        join(root, 'src-tauri', 'Cargo.toml'),
      ],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    ),
  );
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const reachable = new Set();
  const visit = id => {
    if (reachable.has(id)) return;
    reachable.add(id);
    for (const dependency of nodes.get(id).deps) {
      if (dependency.dep_kinds.some(kind => kind.kind === null)) visit(dependency.pkg);
    }
  };
  visit(metadata.resolve.root);
  return metadata.packages
    .filter(pkg => reachable.has(pkg.id) && pkg.source)
    .map(pkg => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      texts: licenseTexts(dirname(pkg.manifest_path)),
    }));
}

/** Crates used on more than one platform appear once. */
export function unique(packages) {
  return [...new Map(packages.map(pkg => [`${pkg.name} ${pkg.version}`, pkg])).values()];
}

function npmPackages() {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  return Object.entries(lock.packages)
    .filter(([path, entry]) => path.startsWith('node_modules/') && !entry.dev && !entry.devOptional)
    .map(([path, entry]) => {
      const directory = join(root, path);
      const manifest = existsSync(join(directory, 'package.json'))
        ? JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
        : {};
      return {
        name: path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length),
        version: entry.version,
        license: entry.license ?? manifest.license,
        texts: licenseTexts(directory),
      };
    });
}

export function render(packages) {
  const byText = new Map();
  const missing = [];
  for (const pkg of packages) {
    if (!pkg.texts.length) {
      missing.push(pkg);
      continue;
    }
    for (const text of pkg.texts) {
      if (!byText.has(text)) byText.set(text, []);
      byText.get(text).push(`${pkg.name} ${pkg.version}`);
    }
  }
  const line = '='.repeat(78);
  const parts = [
    'AstroNav Mission Control - Third-party notices',
    '',
    'AstroNav Mission Control is free software by YoupSpace under GPL-3.0. It includes the',
    'open-source components listed below. Each component is licensed under its own',
    'terms, which are reproduced in this file.',
    '',
    'The Linux AppImage also contains system libraries from Ubuntu, such as WebKitGTK and',
    'GTK (LGPL). Their licenses and links to their source code are inside the AppImage. Run',
    'it with --appimage-extract and open',
    'squashfs-root/usr/share/doc/astronav-mission-control/SYSTEM_LIBRARIES.txt.',
    '',
    line,
    'Components',
    line,
    '',
    ...packages.map(pkg => `${pkg.name} ${pkg.version} (${pkg.license ?? 'unknown'})`),
  ];
  if (missing.length) {
    parts.push(
      '',
      line,
      'Components without a bundled license file',
      line,
      '',
      'These components declare their license in their package metadata. The full',
      'license text is available at https://spdx.org/licenses/.',
      '',
      ...missing.map(pkg => `${pkg.name} ${pkg.version} (${pkg.license ?? 'unknown'})`),
    );
  }
  for (const [text, users] of byText) {
    parts.push('', line, `Used by: ${users.join(', ')}`, line, '', text);
  }
  return `${parts.join('\n')}\n`;
}

function main() {
  const packages = [...unique(TARGETS.flatMap(rustPackages)), ...npmPackages()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const rejected = packages.filter(pkg => !isAllowed(pkg.license));
  if (rejected.length) {
    for (const pkg of rejected)
      console.error(`Disallowed or unknown license: ${pkg.name} ${pkg.version} (${pkg.license ?? 'none'})`);
    process.exit(1);
  }
  writeFileSync(output, render(packages));
  console.log(`Wrote ${packages.length} components to ${output}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
