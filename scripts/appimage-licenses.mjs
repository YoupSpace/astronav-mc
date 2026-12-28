// Collects the license and source link of every Ubuntu package that ends up in the AppImage.
// Usage: node scripts/appimage-licenses.mjs <AppDir> <output directory>
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  copyFileSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DPKG_INFO = '/var/lib/dpkg/info';
const COMMON_LICENSES = '/usr/share/common-licenses';

// linuxdeploy moves files from /lib/x86_64-linux-gnu and /usr/lib/x86_64-linux-gnu to usr/lib.
const withoutMovedParts = path => path.replace(/^\/usr\//, '/').replace(/^\/lib\/[^/]+-linux-gnu\//, '/lib/');

/** Maps every installed file to its package, by the path it can have in the AppDir. */
export function indexPackages(lists) {
  return new Map(lists.flatMap(([pkg, files]) => files.map(file => [withoutMovedParts(file), pkg])));
}

export function packageOf(file, index) {
  return index.get(withoutMovedParts(`/${file}`));
}

export function sourceUrl({ source, sourceVersion }) {
  return `https://launchpad.net/ubuntu/+source/${source}/${sourceVersion}`;
}

export function render(packages) {
  return `${[
    'AstroNav Mission Control - System libraries in the AppImage',
    '',
    'The AppImage contains files from the Ubuntu packages below, unchanged except for',
    'the library paths that let them run from the AppImage. Each package keeps its own',
    'license: see ../<package>/copyright. License texts that several packages share are',
    'in ../../common-licenses.',
    '',
    'The link of each package leads to the source code of exactly that version.',
    '',
    'The program that starts the AppImage is not from Ubuntu: see APPIMAGE_STARTER.txt.',
    '',
    ...packages.map(pkg => `${pkg.name} ${pkg.version}\n  ${sourceUrl(pkg)}`),
  ].join('\n')}\n`;
}

function isElf(path) {
  const header = Buffer.alloc(4);
  const file = openSync(path, 'r');
  readSync(file, header, 0, 4, 0);
  closeSync(file);
  return header.equals(Buffer.from('\x7fELF', 'latin1'));
}

function installedPackages() {
  const format = '${Package}\\t${Version}\\t${source:Package}\\t${source:Version}\\n';
  const rows = execFileSync('dpkg-query', ['-W', '-f', format], { encoding: 'utf8' }).trim().split('\n');
  return new Map(
    rows.map(row => {
      const [name, version, source, sourceVersion] = row.split('\t');
      return [name, { name, version, source, sourceVersion }];
    }),
  );
}

function main([appDir, output]) {
  if (!appDir || !output) throw new Error('Usage: appimage-licenses.mjs <AppDir> <output directory>');
  const index = indexPackages(
    readdirSync(DPKG_INFO)
      .filter(name => name.endsWith('.list'))
      .map(name => [name.replace(/(:[^:]+)?\.list$/, ''), readFileSync(join(DPKG_INFO, name), 'utf8').split('\n')]),
  );
  const used = new Set();
  const unknown = [];
  for (const entry of readdirSync(join(appDir, 'usr'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(appDir, path);
    if (file.startsWith('usr/share/doc/')) continue;
    const pkg = packageOf(file, index);
    if (pkg) used.add(pkg);
    else if (isElf(path) && file !== 'usr/bin/astronav-mission-control') unknown.push(file);
  }
  if (unknown.length) throw new Error(`No Ubuntu package found for:\n${unknown.join('\n')}`);

  const installed = installedPackages();
  const packages = [...used].sort().map(name => installed.get(name));
  rmSync(output, { recursive: true, force: true });
  for (const { name } of packages) {
    const directory = join(output, 'doc', name);
    mkdirSync(directory, { recursive: true });
    copyFileSync(`/usr/share/doc/${name}/copyright`, join(directory, 'copyright'));
  }
  // -L, because a link to the build machine's own files is broken inside the AppImage.
  execFileSync('cp', ['-rL', COMMON_LICENSES, join(output, 'common-licenses')]);
  const directory = join(output, 'doc', 'astronav-mission-control');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'SYSTEM_LIBRARIES.txt'), render(packages));
  copyFileSync(new URL('appimage-starter-licenses.txt', import.meta.url), join(directory, 'APPIMAGE_STARTER.txt'));
  console.log(`Collected the licenses of ${packages.length} Ubuntu packages in ${output}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
