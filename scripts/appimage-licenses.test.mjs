import { describe, expect, it } from 'vitest';
import { indexPackages, packageOf, render } from './appimage-licenses.mjs';

const index = indexPackages([
  [
    'libgtk-3-0',
    ['/usr/lib/x86_64-linux-gnu/libgtk-3.so.0', '/usr/lib/x86_64-linux-gnu/gtk-3.0/3.0.0/immodules/im-thai.so'],
  ],
  ['libpcre3', ['/lib/x86_64-linux-gnu/libpcre.so.3']],
]);

describe('packageOf', () => {
  it('finds libraries and modules that linuxdeploy moved to usr/lib', () => {
    expect(packageOf('usr/lib/libgtk-3.so.0', index)).toBe('libgtk-3-0');
    expect(packageOf('usr/lib/gtk-3.0/3.0.0/immodules/im-thai.so', index)).toBe('libgtk-3-0');
    expect(packageOf('usr/lib/libpcre.so.3', index)).toBe('libpcre3');
  });
  it('finds files that kept their path', () => {
    expect(packageOf('usr/lib/x86_64-linux-gnu/libgtk-3.so.0', index)).toBe('libgtk-3-0');
  });
  it('does not guess for a file no package owns', () => {
    expect(packageOf('usr/lib/libother.so.1', index)).toBeUndefined();
  });
});

describe('render', () => {
  it('links to the source of the exact version, which can differ from the package version', () => {
    const text = render([{ name: 'libfoo1', version: '1.0-2+b1', source: 'foo', sourceVersion: '1:1.0-2' }]);
    expect(text).toContain('libfoo1 1.0-2+b1\n  https://launchpad.net/ubuntu/+source/foo/1:1.0-2');
  });
});
