import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TAG = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

function cargoPackageVersion(cargoToml) {
  let inPackage = false;
  for (const raw of cargoToml.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inPackage = line === '[package]';
      continue;
    }
    const match = inPackage && line.match(/^version\s*=\s*"([^"]+)"/);
    if (match) return match[1];
  }
  return undefined;
}

export function checkVersions({ tag, packageJson, cargoToml, tauriConf }) {
  const tagMatch = tag.match(TAG);
  if (!tagMatch) return [`Tag "${tag}" must look like v<major>.<minor>.<patch>[-pre]`];
  const expected = tagMatch[1];
  const cargo = cargoPackageVersion(cargoToml);
  if (cargo === undefined) return ['src-tauri/Cargo.toml has no [package] version'];
  const found = {
    'package.json': JSON.parse(packageJson).version,
    'src-tauri/Cargo.toml': cargo,
    'src-tauri/tauri.conf.json': JSON.parse(tauriConf).version,
  };
  return Object.entries(found)
    .filter(([, version]) => version !== expected)
    .map(([file, version]) => `${file} has version ${version}, tag ${tag} expects ${expected}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME ?? '';
  const problems = checkVersions({
    tag,
    packageJson: readFileSync('package.json', 'utf8'),
    cargoToml: readFileSync('src-tauri/Cargo.toml', 'utf8'),
    tauriConf: readFileSync('src-tauri/tauri.conf.json', 'utf8'),
  });
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`All versions match ${tag}`);
}
