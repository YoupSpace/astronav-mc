import { describe, expect, it } from 'vitest';
import { isAllowed, render, TARGETS, unique } from './generate-notices.mjs';

describe('isAllowed', () => {
  it('accepts permissive licenses and choices', () => {
    expect(isAllowed('MIT')).toBe(true);
    expect(isAllowed('MIT OR Apache-2.0')).toBe(true);
    expect(isAllowed('MIT/Apache-2.0')).toBe(true);
    expect(isAllowed('(MIT OR Apache-2.0) AND Unicode-3.0')).toBe(true);
    expect(isAllowed('Apache-2.0 WITH LLVM-exception')).toBe(true);
  });
  it('accepts a choice when one side is allowed', () => {
    expect(isAllowed('GPL-3.0 OR MIT')).toBe(true);
  });
  it('rejects copyleft, unknown, and missing licenses', () => {
    expect(isAllowed('GPL-3.0')).toBe(false);
    expect(isAllowed('LGPL-2.1-or-later')).toBe(false);
    expect(isAllowed('MIT AND GPL-2.0')).toBe(false);
    expect(isAllowed('SEE LICENSE IN LICENSE.txt')).toBe(false);
    expect(isAllowed(undefined)).toBe(false);
  });
});

describe('render', () => {
  it('lists every component and deduplicates identical license texts', () => {
    const text = render([
      { name: 'a', version: '1.0.0', license: 'MIT', texts: ['MIT text'] },
      { name: 'b', version: '2.0.0', license: 'MIT', texts: ['MIT text'] },
      { name: 'c', version: '3.0.0', license: 'ISC', texts: [] },
    ]);
    expect(text).toContain('a 1.0.0 (MIT)');
    expect(text).toContain('Used by: a 1.0.0, b 2.0.0');
    expect(text.match(/MIT text/g)).toHaveLength(1);
    expect(text).toContain('Components without a bundled license file');
  });
});

describe('platforms', () => {
  it('covers Windows and Linux, and lists a shared crate once', () => {
    expect(TARGETS.join()).toMatch(/windows.*linux/);
    const shared = { name: 'serde', version: '1.0.0' };
    expect(unique([shared, { name: 'gtk', version: '0.18.2' }, { ...shared }])).toHaveLength(2);
  });
});
