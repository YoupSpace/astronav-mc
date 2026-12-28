# Releasing AstroNav Mission Control

A release is a version tag on `main`. Pushing the tag starts the `Release` workflow, which builds,
signs and publishes the Windows and Linux packages to this repository's
[releases](https://github.com/YoupSpace/astronav-mc/releases). Installed copies find the new version through `latest.json` on their next start.

## Version numbers

Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html):

- **Patch** (`0.3.1`): fixes only, no change in behaviour that users need to learn.
- **Minor** (`0.4.0`): new features or visible changes to existing ones.
- **Major** (`1.0.0`): changes that break compatibility, such as a new local data format,
  dropping a supported platform or requiring newer Nano firmware.

A tag with a suffix (`v0.4.0-beta.1`) is published as a pre-release. Installed apps ignore
pre-releases, so testers download them by hand.

## Checklist

### 1. Prepare on a release branch

- [ ] Create a branch from `main`, for example `release/vX.Y.Z`.

- [ ] Set the same version in `package.json`, `src-tauri/Cargo.toml` and
      `src-tauri/tauri.conf.json`, then run `npm install` and `cargo check` (in `src-tauri`) so
      `package-lock.json` and `Cargo.lock` follow.
- [ ] Move the entries under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) into a new
      `## [x.y.z] - YYYY-MM-DD` section and update the compare links at the bottom.
- [ ] Read that section as a user would: it becomes the text of the GitHub release (see
      [release notes](#release-notes)). `node scripts/release-notes.mjs vX.Y.Z` prints the result.
- [ ] If dependencies changed, run `npm run notices` and commit
      `THIRD_PARTY_NOTICES.txt`.
- [ ] If the user manual or the README needs updating for this release, do it now:
      [USER_MANUAL.md](USER_MANUAL.md), [README.md](README.md) and
      [README.nl.md](README.nl.md). Keep the English and Dutch READMEs in step.
- [ ] Run the local checks:

  ```powershell
  npm run typecheck
  npm run lint
  npm run format:check
  npm test
  node scripts/check-version.mjs vX.Y.Z
  Push-Location src-tauri
  cargo fmt --check
  cargo clippy --all-targets -- -D warnings
  cargo test
  Pop-Location
  ```

- [ ] Test the build by hand with a real Nano on Windows and, for releases that touch device or
      platform code, on Linux: detection, a settings save with read-back, eject, import, replay,
      CSV export and, if the release touches it, the firmware update and the overlay export.

### 2. Merge to `main`

- [ ] Open a pull request from the release branch to `main` and merge it once `CI` is green.
- [ ] Wait for the `CI` run on the merge commit. The release waits for it too, and fails if
      there is no CI run for the tagged commit.
- [ ] `CI` skips pushes that change only Markdown, `assets/` or `LICENSE`. If the commit you are
      about to tag changed nothing else (for example, only the changelog), start `CI` by
      hand first: **Actions → CI → Run workflow** on `main`, or
      `gh workflow run ci.yml --ref main`.

### 3. Tag

```powershell
git switch main
git pull
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

The tag must point at a commit on `main`, or the workflow stops.

### 4. Watch the workflow

The `Release` workflow (`.github/workflows/release.yml`), in order:

1. Checks that the tag is on `main`.
2. Takes the release text from `CHANGELOG.md` (`scripts/release-notes.mjs`), and stops if the
   version has no section.
3. Waits for `CI` on the same commit to pass (up to 30 minutes).
4. Checks that the three version fields match the tag (`scripts/check-version.mjs`).
5. Regenerates the third-party notices.
6. Builds and signs the Windows NSIS installer, then the Linux AppImage, `.deb` and `.rpm`, one
   after the other, into a **draft** release that shares one `latest.json`.
7. Publishes the draft once both platforms have uploaded.

A failed platform build leaves only a draft, which installed apps cannot see.

### 5. After publishing

- [ ] Open the release on GitHub and check the assets: `*-setup.exe`,
      `*.AppImage`, `*.deb`, `*.rpm`, the `.sig` files for the installer and the AppImage, and
      `latest.json` with both a Windows and a Linux entry.
- [ ] Install the previous version on a test machine and confirm it offers the update and
      installs it.
- [ ] Update the [wiki manual](https://wiki.youpspace.com/software/astronav-mc/) if screens or
      steps changed.

## Release notes

The changelog section of a version is the body of its public GitHub release. Nano owners read it,
not only developers.

- Use the headings `### Added`, `### Changed`, `### Fixed` and `### Security`. Leave out empty ones.
- One bullet per change, in one or two plain sentences: what the user will notice, not how it was
  built. "Exports can be cancelled", not "refactored the export pipeline".
- Name screens and buttons exactly as the app shows them, in bold: **Settings → Application**.
- Write anything safety-related (pyro, firmware) as an instruction: "Disconnect any pyro
  hardware before updating."
- No relative links, branch names, pull request numbers, customer names or emoji.

## Fixing a bad release

Published releases are not edited in place, because installed apps may already have the files.

- **Wrong notes only:** edit the release text on GitHub and fix `CHANGELOG.md` so the two agree.
- **A broken build:** fix the problem, bump the patch version and release again. Installed apps
  move to the new version on their next start.
- **A build that must not be installed:** mark the release as a draft or delete it
  straight away. `releases/latest` then points at the previous release
  again, so apps stop offering it. Then ship a fixed patch release.

Never delete and reuse a tag that has been published.

## Secrets and signing

The workflow needs two repository secrets on `YoupSpace/astronav-mc`:

| Secret | Used for |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | Signing the updater artifacts |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Unlocking that key |

The public half of the signing key is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.
Keep an offline backup of the private key. If it is lost, installed copies can no longer verify
updates and every user has to reinstall by hand. Never commit it.

A local `npm run tauri build` also needs `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in the environment, because updater artifacts are enabled.
Use `npm run tauri build -- --no-bundle` to compile without signing.

The Windows installer is not Authenticode-signed, so SmartScreen may warn on first install.
Signing the executable and installer with a code-signing certificate is done outside this
repository.

## Paths that installed apps depend on

- **`astronav-mc-releases`:** versions up to v0.5.0 look for updates under this old repository name.
  GitHub redirects it here. Never create a new repository with that name, because that ends the
  redirect and those apps stop getting updates.
- **`assets/discord-logo.png` on `main`:** Discord loads this image for every installed version. Do
  not move or rename it.
