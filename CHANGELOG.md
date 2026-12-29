# Changelog

Every notable change to AstroNav Mission Control is listed here. The format follows
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and version numbers follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The section of a version is also the text of its GitHub release.

## [Unreleased]

## [0.6.1] - 2026-12-29

### Added

- Two example flights by YoupSpace, on a B4-4 and a C6-5 motor, so you can try the replay and the
  overlay studio before your own first flight. They are marked **Example**, do not count in the
  slides on Overview, and stay away once you delete them. **Settings → Application** removes
  both or puts them back.

### Fixed

- The help link of the replay opens the wiki page about the replay instead of the one about the
  video overlay.

## [0.6.0] - 2026-12-28

### Added

- The flight computer report explains the values of firmware v1.3.0: the pyro reason *no inertial
  climb*, the apogee trigger *baro override* (with a warning that the parachute may have come a
  little late), and a new **Accelerometer check** card with the highest climb speed the
  accelerometer measured, on the vertical or the pad axis.
- The overlay studio previews HEVC and other videos the app cannot play directly, through a
  temporary H.264 copy. This needs FFmpeg. The export still uses the original video.
- The replay has two layouts. **One timeline** shows all charts under one time axis. **Separate charts** gives each
  chart its own panel, with exact values under the mouse. The app remembers your choice.
- The replay shows next to the charts how the height and speed compare with the flight estimates.

### Changed

- AstroNav Mission Control is open source under GPL-3.0. The source, the releases and the public
  README now share one repository, `YoupSpace/astronav-mc`. The app looks there for updates, and the
  **About** window links to the source.
- Every page has one plain title, the same as in the sidebar, without a small label above it.
  The tabs of Settings are to the right of its title.
- Overview has slides next to the flight computer: the next flight, the highest flight, the altitude per flight, and how
  far the flights were from their estimates. They count the flights on the flight computer and in the local library.
  The slides move on by themselves, and wait while the mouse is on them.
- Overview shows what the flight computer expects on the **Next flight**: launch detection, speed,
  altitude range and pyro, drawn from its settings. Below it are the altitude, top speed, burn time and
  flight time of the last flight. The flight computer, with its firmware version and checks, is on the left.
- Settings shows all settings in one compact list. The **Next flight** drawing next to it changes while
  you type, and one panel explains the selected setting.
- The replay is titled with the flight's file name and fits in the window: all charts share one time axis and
  one cursor, next to the 3D view and the numbers of the whole flight. Click or drag in the charts to move
  through the flight, and enlarge a chart to read exact values.
- The replay starts with a bar that says whether the flight computer found a problem, with every check next to it. The
  explanations, the flight estimates and the data warnings are below the charts, with a drawing of the flight against its
  estimate and the time, height and speed at launch, burnout, apogee, pyro and landing.
- Imported flights are called the **Local library** everywhere.
- Small grey text has more contrast.
- Overview shows the AstroNav Nano as a 3D model instead of a drawn rocket. It turns into place when a flight
  computer connects, and follows the mouse.
- Pages show grey placeholders while they load, in the size of the content that follows, instead of a
  spinner.
- Flights shows the logs on the flight computer and the local library in one table, with a small altitude
  curve for each flight. An imported flight is listed once. You can click anywhere on a row to open the
  replay.
- Overlay studio has a timeline with the video and the flight below the preview. Drag the flight until its
  launch line is on the launch in the video. **Export MP4** is next to the page title.
- Settings counts your unsaved changes and shows **Save changes** only when there are any.
- The **About** window opens the third-party licenses in the same window.
- Small text is larger, also in the charts, and panels, rows and page margins take less space.
- Pages, dialogs, messages and opened sections appear with a short animation, and buttons respond when
  you press them. The status dot of the flight computer pulses once instead of all the time.
- The flight computer and **Eject** are one control at the top right. After you save settings it says on every
  page that they are not applied yet, until you eject.

### Fixed

- The AppImage contains the licenses of the Ubuntu libraries inside it, with links to their source code.
- Unsaved settings are dropped when another Nano replaces the connected one, so they can no longer be saved to
  the wrong Nano. A flight can no longer be deleted from another Nano with a log of the same name.
- A cancelled or failed video export keeps the file it was going to replace.
- Saving settings that something else changed on the Nano in the meantime reports a conflict again, and **Reload
  device values** shows the values of the Nano. Edits do not come back after an eject.
- **Install to bootloader drive** only appears when the update left the Nano in its bootloader, so an unplugged Nano no
  longer leads to a write to another board in BOOTSEL mode.
- Overview asks which Nano to use when a second one is connected, instead of showing only an error.
- The video overlay puts the launch of the flight on the launch point. It used the start of the log, which
  is about one second earlier, so the telemetry came that much too late. Until the launch the clock counts
  down with the values from the pad.
- Updating the Nano firmware works in one click again. The Nano could restart into its bootloader
  while Windows was still opening the serial port; that was reported as a failed update ("A device
  which does not exist was specified") and needed a second click.
- Ejecting the Nano no longer shows "did not accept the eject command" when the Nano switches to
  flight mode before Windows has its answer.
- Configuration shows "No flight computer connected" after an eject or unplug, instead of the error
  "The device is being ejected". After a failed eject the settings are read again.
- Exporting a flight over its own source file is refused instead of emptying the file, and a failed
  export no longer destroys an earlier one.
- Two settings saves at the same moment no longer overwrite each other; the second reports a
  conflict.
- `Settings.ini` is read correctly when it starts with a UTF-8 BOM or has comments behind a section
  header.
- Estimated altitude and speed are limited to what the firmware accepts (100,000 m and 3,000 m/s).
- Closing the app no longer hangs when Discord does not respond.
- The overlay preview shows its "Choose a launch video" hint again.

### Security

- The app window can load only the videos you pick, instead of every file in your home folder.

## [0.5.0] - 2026-12-07

### Added

- With **Fire apogee pyro** disabled, the minimum pyro height and the pyro delay are greyed out
  with a note that they are not used. A field with an error stays editable.
- **Units** setting on the Application tab: Metric (m, m/s, °C) or Imperial (ft, ft/s, °F). Heights,
  speeds and temperatures are converted everywhere Mission Control shows them, including the
  settings fields, charts, replay, archive, overview, flight estimates, the video overlay and
  Discord. The Nano and Settings.ini stay metric: typed feet are saved as metres, unchanged values
  are written back exactly, and the 5 m pyro floor holds (16.4 ft). Estimator inputs stay metric.
- The video overlay's rocket name follows the selected flight log (`ROCKET_NAME`), or is
  ASTRONAV NANO when the log has none. A name you type stays until you choose **Use the name from
  the flight log**.
- Configuration has a **Pyro delay after apogee** (`APOGEE_PYRO_DELAY_S`, 0–10 s) under Recovery,
  with a warning that the rocket must still be above the minimum pyro height when the delay ends,
  and a **Rocket name** (`ROCKET_NAME`, up to 24 characters, the same characters the firmware
  keeps) under Other settings. Both are hidden for firmware that does not write them.
- Flight log findings show the rocket name, the pyro delay used, and explain the new pyro reasons
  `delay_pending` and `below_min_height_after_delay`.
- Configuration has an **Other settings** section at the bottom, set apart from the flight
  settings, with the status LED brightness (`LED_BRIGHTNESS_PCT`, 1–100 %) and which LEDs are
  used (`LED_MODE`: both, LED 1, LED 2 or off). Choosing Off shows a warning. A board that
  reports one status LED (`[otp]` `BOARD_STATUS_LEDS=1`, Nano v1.1) gets only On and Off. The section is
  hidden for firmware that does not write these keys.
- Mission replay shows a 3D rocket for logs from firmware v1.2.9 and newer. It turns with the
  logged 200 Hz gyro attitude quaternion (`q_w`..`q_z`), interpolated between rows, with the
  board axes drawn X red, Y green and Z blue. When `att_valid` is 0 the rocket turns grey and a
  warning explains why. Drag to orbit, scroll to zoom. Older logs keep the 2D roll/pitch view.
  Rendering uses three.js (MIT).
- Flight estimates panel folds shut by default and shows the verdicts in one line. Open, it has a
  compact table (set, flown, a margin bar with a verdict and the suggestion per row) and the
  Settings.ini lines used and suggested, with a copy button. No comparison or suggestion when `BARO_CLIMB_M` says the barometer did not see the climb
  (it used to suggest settings from barometer noise).
- Key flight numbers in the phase panel above the timeline: apogee, burn time, top speed (from the
  climb only) and the descent speed under the parachute. Flight estimates compares with the same
  apogee and top speed. Altitude and speed are left out when `BARO_CLIMB_M` says the
  barometer did not see the climb.
- Acceleration chart shows the X, Y and Z axes in red, green and blue instead of the total; the
  Acceleration and Rotation rate charts get a checkbox per line. A board mounted with X towards the
  tail is recognised on the pad; the charts and the 3D arrows then show the board turned 180° about Z
  (X and Y turned around), with a small note.
- Spin in the climb card in the flight computer report: turns about the long axis from launch to
  apogee and the highest rate, integrated from the logged gyro X.
- Rotation rate chart with the gyro X, Y and Z rates in red, green and blue.
- Flight computer report: explains the log's summary lines (pyro blocked reason, apogee trigger,
  barometer climb, `BARO_SEALED`, `ATTITUDE`, timing gaps, battery, dropped rows). The parser
  keeps every `# KEY=value` line as `logSummary`, and the `# FINAL_KEY=value` lines at the end of
  a long flight replace the header values.
- Replay of a long log (over 10,000 rows) also loads every row, so spin, the rebuilt attitude and
  the flight numbers are not computed from the thinned chart copy. Opening a flight from the
  connected device can now load every row too.
- Logs from firmware older than v1.2.9 get the 3D view too: Mission Control rebuilds the
  attitude from the 20 Hz gyro columns (levelled on the pad, rates interpolated between rows)
  and labels it approximate. It stops trusting it once the logged gyro clipped.
- Enlarge button on the 3D view; Esc or the button returns to the page.
- The parser reads `att_valid`, `tilt_deg`, `tilt_dir_deg`, `spin_deg` and `q_w`..`q_z`. Missing
  columns stay empty, so older logs open as before.

## [0.4.4] - 2026-12-03

### Changed

- Minimum pyro height can no longer be set below 5 m. A lower value is set back to 5 m when you
  leave the field or save, and a red dialog explains why. The settings validation in the Rust
  side rejects values below 5 m as well. This matches firmware v1.2.6, which enforces the same
  floor on the Nano.

## [0.4.3] - 2026-11-23

### Changed

- Overlay studio renders the MP4 export with the same canvas code as the preview: each distinct
  overlay look is rendered to a transparent PNG and FFmpeg lays the frames over the video with
  its `overlay` filter. The ASS subtitle renderer, whose text came out about 25% smaller than
  the preview, is removed. Portrait videos get frames at the size FFmpeg decodes after rotation.
- Overlay text scales with the video and has a dark outline; values sit right-aligned in a fixed
  column and update ten times per second. Mission strip draws columns and wraps onto a second
  line instead of running off the frame; Side rail stacks label over value; Center mission
  centres its readings in the lower third.
- The orientation rockets are drawn as a clean rocket shape. **Roll rocket**, **Pitch rocket**
  and **Yaw rocket** are separate options: roll is a rear view whose fins spin, pitch a side view
  upright at 90 degrees, and yaw the turn since launch.

### Added

- The log reader reads the `yaw_deg` column that AstroNav Nano firmware v1.2.5 and newer logs.
  For older logs the **Yaw rocket** option is disabled.

## [0.4.2] - 2026-11-22

### Fixed

- Flight replay charts start at the first sample and end at the last one instead of at 0 s.
  Timestamps are milliseconds since the Nano was switched on, so a short flight logged minutes
  after power-on was squeezed into the right edge of the chart. The time axis and the tooltip
  now show seconds since the start of the log, with one decimal for flights up to 20 s.

## [0.4.1] - 2026-10-30

### Added

- **Help me estimate** in the **Flight estimation** settings group: from the liftoff weight and
  the motor's total impulse (optionally average thrust, body diameter, propellant weight and
  drag) it fills in the estimated altitude, estimated speed and both margins. The speed is
  always rounded up.
- **Flight estimates** panel in the flight replay: the estimates the flight used, how the rocket
  flew compared with them, and suggested values for the next flight as `Settings.ini` lines.
  Needs Nano firmware v1.2.3 or later, which saves the estimates in each flight log.

### Fixed

- Estimates stay finite and within the firmware limits.
- No suggestions are offered after a failed flight.

## [0.4.0] - 2026-10-29

### Added

- **Eject** button in the top bar. It waits for running device reads, refuses to run during a
  settings save, import, video export or firmware update, and never forces the drive off. On
  Linux it uses udisks.
- A warning before **Eject** discards unsaved settings.
- **Minimum pyro height** setting in a new **Recovery** group (default 5 m), shown only when the
  Nano's firmware writes it (v1.2.2 or later). The app warns below 5 m and when it is 0.
- Help links from page titles, settings groups, the firmware dialog and eject errors to the
  YoupSpace wiki.

### Fixed

- The **Unsaved changes** badge no longer flashes while device values load.

## [0.3.0] - 2026-10-26

### Added

- AstroNav Nano firmware updates. When a Nano is connected, the app checks
  `YoupSpace/AstroNav-Nano` for a newer release and, after you confirm, downloads it, verifies
  its SHA-256 checksum, restarts the Nano into its bootloader and installs it.

### Changed

- Firmware downloads use reqwest 0.13 with the operating system's certificate store.
- With Discord activity off, the app no longer contacts Discord on every page change.

### Fixed

- Turning Discord activity off removes it even when an update was already queued.
- After Discord restarts, the next presence update reconnects immediately.
- The name of a replayed flight appears in Discord as soon as the flight list has loaded.
- CI on Linux installs `libudev-dev`.

## [0.2.2] - 2026-10-11

### Added

- Optional Discord Rich Presence (off by default) under Settings → Application.

### Changed

- The top bar greeting stays visible while you move between pages.

## [0.2.1] - 2026-10-11

### Added

- New rocket icon for the app, taskbar and installer.
- **About** window with the version, credits, open-source licenses and links.
- A short welcome message on Overview.

### Changed

- Settings → Application holds only the update preferences. Credits and licenses moved to the
  About window.
- The top bar no longer repeats the page name.
- On/off values in `Settings.ini` also accept `yes`/`no`, `on`/`off` and `1`/`0`.

### Fixed

- Incomplete diagnostics from the Nano are filled in from the live device data instead of being
  shown as unknown.

## [0.2.0] - 2026-10-09

### Added

- Linux support (x86_64): AppImage with self-update, plus `.deb` and `.rpm` packages.
- Automatic Nano detection on Linux when the desktop mounts the drive. Network drives are skipped.

## [0.1.2] - 2026-10-09

### Added

- Instant detection when a Nano is plugged in or removed. Network and optical drives are skipped.
- Settings → Application lists the open-source components and their licenses.

### Changed

- Overlay studio is labelled as experimental.
- Video export uses the full-resolution flight data, runs one export at a time, can be
  cancelled, cleans up temporary files and refuses to overwrite the source video.
- Device operations run in the background so the interface stays responsive.

### Fixed

- Library information survives a file being briefly unavailable. The "imported" mark compares
  file contents, so it stays correct after a log is renamed or copied.
- Unsaved settings survive a device refresh, recovery copies never overwrite each other and no
  temporary files are left on the Nano.
- Unplugging the selected Nano clears the selection instead of showing stale data.

## [0.1.1] - 2026-10-08

### Changed

- Settings are split into a **Device** tab and an **Application** tab.
- The installer shows the license before installing.

### Fixed

- The app and the video export no longer open a console window on Windows.

## [0.1.0] - 2026-10-08

### Added

- First release: Nano detection, settings editing with recovery copy and read-back
  verification, flight log import and CSV export, mission replay with synchronized charts,
  overlay studio and signed self-updates on Windows.

[Unreleased]: https://github.com/YoupSpace/astronav-mc/compare/v0.6.1...HEAD
[0.6.1]: https://github.com/YoupSpace/astronav-mc/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/YoupSpace/astronav-mc/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/YoupSpace/astronav-mc/compare/v0.4.4...v0.5.0
[0.4.4]: https://github.com/YoupSpace/astronav-mc/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/YoupSpace/astronav-mc/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/YoupSpace/astronav-mc/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/YoupSpace/astronav-mc/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/YoupSpace/astronav-mc/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/YoupSpace/astronav-mc/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/YoupSpace/astronav-mc/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/YoupSpace/astronav-mc/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/YoupSpace/astronav-mc/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/YoupSpace/astronav-mc/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/YoupSpace/astronav-mc/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/YoupSpace/astronav-mc/releases/tag/v0.1.0
