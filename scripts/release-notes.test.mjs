import { describe, expect, it } from 'vitest';
import { releaseNotes } from './release-notes.mjs';

const changelog = `# Changelog

## [Unreleased]

## [0.2.0] - 2026-01-02

### Added

- First line
  wrapped here.
- Second.

### Fixed

- Third.

## [0.1.0] - 2026-01-01

- Oldest.

[0.1.0]: https://example.com
`;

describe('releaseNotes', () => {
  it('returns one section with wrapped lines joined', () => {
    expect(releaseNotes(changelog, 'v0.2.0')).toBe(
      '### Added\n\n- First line wrapped here.\n- Second.\n\n### Fixed\n\n- Third.',
    );
  });
  it('leaves out the links below the last section', () => {
    expect(releaseNotes(changelog, 'v0.1.0')).toBe('- Oldest.');
  });
  it('returns nothing for a version without entries', () => {
    expect(releaseNotes(changelog, 'v0.3.0')).toBe('');
    expect(releaseNotes(changelog, 'Unreleased')).toBe('');
  });
});
