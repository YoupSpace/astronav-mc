import { describe, expect, it } from 'vitest';
import { checkVersions } from './check-version.mjs';

const files = v => ({
  packageJson: JSON.stringify({ name: 'x', version: v }),
  cargoToml: `[package]\nname = "x"\nversion = "${v}"\n\n[dependencies]\nserde = { version = "1" }\n`,
  tauriConf: JSON.stringify({ productName: 'x', version: v }),
});

describe('checkVersions', () => {
  it('accepts matching versions', () => {
    expect(checkVersions({ tag: 'v0.2.0', ...files('0.2.0') })).toEqual([]);
  });
  it('accepts matching pre-release versions literally', () => {
    expect(checkVersions({ tag: 'v0.2.0-beta.1', ...files('0.2.0-beta.1') })).toEqual([]);
  });
  it('reports each mismatching file', () => {
    const problems = checkVersions({ tag: 'v0.2.0', ...files('0.1.0') });
    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toMatch(/package\.json.*0\.1\.0/);
    expect(problems.join('\n')).toMatch(/Cargo\.toml.*0\.1\.0/);
    expect(problems.join('\n')).toMatch(/tauri\.conf\.json.*0\.1\.0/);
  });
  it('rejects a tag without leading v', () => {
    expect(checkVersions({ tag: '0.2.0', ...files('0.2.0') })).toEqual([
      'Tag "0.2.0" must look like v<major>.<minor>.<patch>[-pre]',
    ]);
  });
  it('rejects a non-version tag', () => {
    expect(checkVersions({ tag: 'release-1', ...files('0.2.0') })[0]).toMatch(/must look like/);
  });
  it('reads the [package] version, not a dependency version', () => {
    const cargoToml = `[dependencies]\nfoo = { version = "9.9.9" }\n\n[package]\nversion = "0.2.0"\n`;
    expect(checkVersions({ tag: 'v0.2.0', ...files('0.2.0'), cargoToml })).toEqual([]);
  });
  it('reports a Cargo.toml without a package version', () => {
    expect(checkVersions({ tag: 'v0.2.0', ...files('0.2.0'), cargoToml: '[package]\nname = "x"\n' })).toEqual([
      'src-tauri/Cargo.toml has no [package] version',
    ]);
  });
});
