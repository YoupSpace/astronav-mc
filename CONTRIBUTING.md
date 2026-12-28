# Contributing

How to propose a change to AstroNav Mission Control. The [development guide](docs/development.md)
explains how to build and test the app.

For a larger change, open an issue first, so nobody builds something that does not fit. Report
security problems privately, as described in the [security policy](SECURITY.md).

By contributing, you agree to license your work under the project's
[GPL-3.0 license](LICENSE). Only submit code that you may license that way.

## Branches

- `main` is always releasable. Release tags are cut from it; see [RELEASING.md](RELEASING.md).
- Every change starts on its own branch from `main` and returns to it through a pull request,
  merged once `CI` is green.
- Keep branches short-lived. Work that must not ship yet stays on its branch until it can.

## Before you open a pull request

- [ ] The checks pass locally. `CI` runs all of them on Windows and Ubuntu 22.04:

  ```powershell
  npm run typecheck
  npm run lint
  npm run format:check
  npm test
  Push-Location src-tauri
  cargo fmt --check
  cargo clippy --all-targets -- -D warnings
  cargo test
  Pop-Location
  ```

- [ ] New behaviour has tests: Vitest and Testing Library next to the component
      (`*.test.tsx`), Rust tests in a `#[cfg(test)]` module beside the code. Device fixtures
      live in `src-tauri/tests/fixtures`.
- [ ] User-visible changes have an entry under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
- [ ] If a screen, button or setting changed, [USER_MANUAL.md](USER_MANUAL.md) says so.
- [ ] If the change touches the files on the Nano, [USB_INTERFACE.md](USB_INTERFACE.md) is still
      true.
- [ ] If you added or upgraded a dependency, `npm run notices` passes and
      `THIRD_PARTY_NOTICES.txt` is committed.
- [ ] Nothing new reaches the network. If it must, the privacy text in `README.md` and
      `README.nl.md` and the table in `docs/development.md` say exactly what and when.

## Code

- The Rust side owns every filesystem, device and network operation. The frontend reaches it
  only through the typed commands in `src/api/index.ts`.
- Interface changes follow [DESIGN.md](DESIGN.md). Colours in CSS come from
  `src/styles/tokens.css`.
- Comments say why, not what, in one or two lines.
- Match the style of the file you are in. `npm run format` and `cargo fmt` do the formatting.

## Commit messages

Write the subject as a plain imperative sentence of about 50 characters ("Keep unsaved settings
across tabs"). Add a body when the reason is not obvious from the diff.

## Documentation

| File | Audience | Purpose |
| --- | --- | --- |
| [README.md](README.md), [README.nl.md](README.nl.md) | Everyone | What the app does and how to install it |
| [docs/development.md](docs/development.md) | Developers | Setup, architecture, troubleshooting |
| [USER_MANUAL.md](USER_MANUAL.md) | Nano owners | Every screen and workflow |
| [USB_INTERFACE.md](USB_INTERFACE.md) | Firmware and app | The contract for files on the Nano |
| [DESIGN.md](DESIGN.md) | Developers | How the interface looks and is organized |
| [CHANGELOG.md](CHANGELOG.md) | Everyone | Every notable change per version, also used as the release text |
| [RELEASING.md](RELEASING.md) | Maintainers | How to cut and fix a release |
