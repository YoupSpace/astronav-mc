# Developing AstroNav Mission Control

How to build, test and find your way around the code. For using the app, see the
[README](../README.md) and the [user manual](../USER_MANUAL.md).

AstroNav Mission Control is a Tauri 2 app: a Rust backend with a React frontend. The contract with
the Nano firmware is in [USB_INTERFACE.md](USB_INTERFACE.md).

## Network access

The app makes three kinds of request, and nothing else:

| Request | When | Can be turned off |
| --- | --- | --- |
| App update check against `YoupSpace/astronav-mc` | At start and on **Check now** | Yes, Settings → Application |
| Firmware check against `YoupSpace/AstroNav-Nano` | When a Nano is connected | No |
| Firmware download, SHA-256 verified before flashing | Only after the user confirms | n/a |

Discord activity (off by default, Settings → Application) talks only to the local Discord app
over IPC. The activity includes the AstroNav logo, which Discord clients (yours and those of
people viewing your profile) load from `raw.githubusercontent.com`, and a button that links to
the releases page.

Imported flights and every other feature work offline. Any change to this list must also update
the privacy text in `README.md` and `README.nl.md`.

## Development

### Prerequisites

- Node.js 24, the version that CI uses. Some tests fail on Node.js 26.
- Rust stable.
- **Windows:** the Tauri 2 prerequisites, Microsoft C++ Build Tools and WebView2.
- **Linux:** the packages CI installs on Ubuntu 22.04:

  ```bash
  sudo apt-get install -y libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
    libayatana-appindicator3-dev librsvg2-dev libudev-dev file
  ```

- Optional, for the overlay export: FFmpeg and FFprobe (see [Video export](#video-export)).

### Run

```powershell
npm install
npm run tauri dev
```

### Run without hardware

`npm run mock-nano` writes a mock Nano drive to a new directory: eight flights and every setting. The flights land
below, inside and above their estimates, and in one of them the pyro did not fire, so every page has data to show. The app then
opens the directory through the real device layer.

```powershell
npm run mock-nano -- "$env:TEMP\mock-nano"
$env:ASTRONAV_MOCK_NANO_PATH="$env:TEMP\mock-nano"
npm run tauri dev
```

On Linux:

```sh
npm run mock-nano -- /tmp/astronav/mock-nano
ASTRONAV_MOCK_NANO_PATH=/tmp/astronav/mock-nano npm run tauri dev
```

With [just](https://just.systems), `just mock` does both steps and keeps the mock Nano in
`src-tauri/target/mock-nano`. `just mock-reset` makes a new one, and `just` lists the other commands.

Or pass `--mock-nano <absolute-directory>` to the executable. To see the app with firmware that lacks the newer
settings, use a copy of `src-tauri/tests/fixtures/mock-nano` instead.

### Checks

`just check` runs all of these:

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

`CI` (`.github/workflows/ci.yml`) runs them on Windows and Ubuntu 22.04 for pull requests and pushes to
`main`, plus a release build: without an installer on Windows, and as an AppImage on Ubuntu. It skips
changes to only Markdown, `assets/` or `LICENSE`.

### Build

```powershell
npm run tauri build -- --no-bundle   # compile only, no signing needed
npm run tauri build                  # installers; needs the signing key, see RELEASING.md
```

Installers are written below `src-tauri/target/release/bundle`.

## Architecture

The Rust backend owns every filesystem, device and network operation. Typed Tauri commands in
`src-tauri/src/lib.rs` are the only boundary with the frontend, and `src/api/index.ts` is their
only caller.

| Module | Owns |
| --- | --- |
| `devices` | The `FlightComputer` contract, Nano discovery, mount watching, the mount adapter and safe eject |
| `busy` | Keeps an eject from running during a save, import, export or firmware update |
| `config` | The `Settings.ini` document, edited without losing unknown keys or comments |
| `flights` | Bounded CSV parsing, analysis and downsampling |
| `storage` | The local library of original CSV files and their metadata |
| `firmware` | Firmware release lookup, download, checksum and installation |
| `updates` | The app's own update check |
| `video` | The overlay MP4 export through FFmpeg |
| `discord` | Discord Rich Presence over local IPC |

The React frontend uses TanStack Query for device and library state, zustand for local stores
and ECharts for telemetry.

`src/assets/astronav-nano.glb` is the Nano V1.3 board, converted and simplified from its EasyEDA STEP
export. The board colors, gold pads and flash chip were added during the conversion.

To support another flight computer that stores files, add another `FlightComputer`. The unused
`SerialTelemetrySource` in `src-tauri/src/devices/serial_future.rs` is a draft contract for live telemetry
over serial. The app has no serial telemetry today.

## Local data

The app keeps its data in the platform's application-data directory:

- **Windows:** `%APPDATA%\com.astronav.missioncontrol\`
- **Linux:** `~/.local/share/com.astronav.missioncontrol/`

```text
flights/<generated UUID>/original.csv
flights/<generated UUID>/metadata.json
recovery/settings-<serial>-<timestamp>.ini
logs/discovery.log
```

The unchanged `original.csv` is the canonical copy. Recovery files stay on the computer and are
never written to the Nano.

## Video export

The overlay export looks for `ffmpeg` and `ffprobe`, in this order:

1. `resources/ffmpeg/bin` and `ffmpeg/bin` next to the executable;
2. the directory in `ASTRONAV_FFMPEG_DIR`;
3. on Windows, common install locations (Program Files, `C:\ffmpeg\bin`, Chocolatey, Scoop,
   winget);
4. `PATH`.

Release builds do not bundle FFmpeg, so users need it installed for the export. The exporter
keeps the source resolution and frame rate, encodes H.264 at high quality and copies the
original audio stream. Video frames are always re-encoded, because the overlay changes their
pixels.

## Troubleshooting

- **Nano not detected:** confirm that it is powered by USB, that the root file is named exactly
  `Settings.ini`, and that `MAGIC` and `VERSION` match the specification. A drive with a
  similarly named file is rejected.
- **Several Nanos connected:** select the intended serial number on Overview.
- **Disconnected during an operation:** reconnect and retry. A Nano that comes back on another
  drive letter is matched by serial number.
- **Settings conflict:** another process changed `Settings.ini`. Reload the device values and
  reapply the edit.
- **A log is unreadable:** the other logs remain usable. The per-log error and data-quality
  warnings give the row.

### Discovery log

Every discovery pass writes to `logs/discovery.log` in the data directory above. It lists every
mounted disk the operating system reports (mount path, filesystem, disk kind, removable and
read-only flags, capacity), then each Nano validation step: `Settings.ini` found, read and
parsed, `MAGIC`, `VERSION`, manifest, serial, or the rejection code and reason. Windows sometimes
reports USB mass-storage devices as fixed disks, so the app probes the root of every mounted
volume for the exact manifest instead of trusting the removable flag.

Set `RUST_LOG` to change the verbosity:

```powershell
$env:RUST_LOG="astronav_mission_control_lib=trace"
npm run tauri dev
```

## Security

Paths from the device are normalised and kept beneath the selected mount. Device data is never
executed, no general filesystem or shell API is exposed to the frontend, CSV and INI files are
checked for size and type, and every deletion needs the user's confirmation. `Howto.txt` is
read-only and the `Website.url` shortcut is never opened. Report vulnerabilities as described in
[SECURITY.md](../SECURITY.md).

## Third-party licenses

[THIRD_PARTY_NOTICES.txt](../THIRD_PARTY_NOTICES.txt) lists the Rust crates and npm packages
of the Windows and Linux builds, and is shown in the app's **About** window. Run `npm run notices`
after changing dependencies. The command fails on licenses outside its allow list. The release
workflow regenerates the file before every build.

The AppImage also contains system libraries from Ubuntu 22.04, such as WebKitGTK and GTK. The release
workflow builds the AppImage once to see which ones, collects their licenses with
`scripts/appimage-licenses.mjs`, and then builds the released AppImage with those files in `usr/share`.
`usr/share/doc/astronav-mission-control/SYSTEM_LIBRARIES.txt` lists every package with a link to its source.
The script stops on a library that no Ubuntu package owns, and CI runs it too.

The program that starts the AppImage comes from the AppImage project. Its licenses are in
`scripts/appimage-starter-licenses.txt`, which names the exact version. The build downloads the newest
version, so compare them before a release: run the AppImage with `--appimage-version`, and update the file
if the commit differs.
