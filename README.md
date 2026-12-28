<div align="center">

<img src="assets/logo.svg" width="96" alt="AstroNav Mission Control logo">

# AstroNav Mission Control

Configure your AstroNav Nano, import its flight logs and replay your flights.

<img src="assets/flags/gb.svg" height="11" alt=""> <b>English</b> &nbsp;|&nbsp; <img src="assets/flags/nl.svg" height="11" alt=""> <a href="README.nl.md">Nederlands</a>

<br>

<a href="https://github.com/YoupSpace/astronav-mc/releases/latest"><img src="assets/download.svg" height="60" alt="Download for Windows and Linux"></a>

<a href="https://github.com/YoupSpace/astronav-mc/releases/latest"><img src="https://img.shields.io/github/v/release/YoupSpace/astronav-mc?style=flat&labelColor=071018&color=1b8f83&logo=github&label=Release" alt="Release"></a>
<a href="https://github.com/YoupSpace/astronav-mc/releases"><img src="https://img.shields.io/github/downloads/YoupSpace/astronav-mc/total?style=flat&labelColor=071018&color=1b8f83&label=Downloads" alt="Downloads"></a>
<img src="https://img.shields.io/badge/Windows-10%20%7C%2011-1b8f83?style=flat&labelColor=071018" alt="Windows 10 and 11">
<img src="https://img.shields.io/badge/Linux-x86__64-1b8f83?style=flat&labelColor=071018" alt="Linux x86_64">
<a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-1b8f83?style=flat&labelColor=071018" alt="License: GPL-3.0"></a>

</div>

<p align="center">
  <img src="assets/screenshots/overview.png" alt="Overview page of AstroNav Mission Control">
</p>

AstroNav Mission Control (AstroNav MC) is the free, open-source desktop app for the **[AstroNav Nano](https://github.com/YoupSpace/AstroNav-Nano)**, a flight controller and data logger for model rockets by [YoupSpace](https://youpspace.com). It runs on Windows and Linux, and your flights stay on your computer.

## Features

- **Automatic detection.** Finds your AstroNav Nano over USB, also when more than one is connected, and shows its identity, health, and last flight.
- **Safe configuration.** Edit flight-estimation, launch-detection, recovery and status LED settings with validation, a local recovery copy, and read-back verification. Show everything in metric or imperial units.
- **Flight estimates.** Estimate apogee and top speed from your rocket and motor, then compare them with the real flight.
- **Flight replay.** Replay flights with synchronized charts for altitude, velocity, acceleration, roll/pitch, temperature, and pressure, plus a 3D view of the rocket's attitude.
- **Firmware updates.** Install new AstroNav Nano firmware from the app. It is downloaded and verified before your Nano is touched.
- **Video overlay.** Put your telemetry on top of your launch video and export it as an MP4.
- **Local library.** Import flight logs to keep them available without a device, and export them as CSV.

| Replay a flight | Compare your flights | Set up your Nano |
|---|---|---|
| <img src="assets/screenshots/replay.png" alt="Replay of a flight with charts, a 3D rocket and the numbers of the flight"> | <img src="assets/screenshots/flights.png" alt="Table of flights with their altitude curves"> | <img src="assets/screenshots/settings.png" alt="Settings of the AstroNav Nano next to a drawing of the next flight"> |

AstroNav MC reads and writes files on a Nano in USB storage mode. It does not show live telemetry.

## Quick start

1. **Install.** Download AstroNav MC from the [latest release](https://github.com/YoupSpace/astronav-mc/releases/latest).
   - **Windows:** run the installer (`*-setup.exe`). No administrator rights are needed.
   - **Linux:** download the `*.AppImage`, make it executable (`chmod +x`), and start it. The AppImage updates itself. On Debian or Ubuntu you can also install the `*.deb` package, and on Fedora or openSUSE the `*.rpm` package.
2. **Connect.** Power your AstroNav Nano over USB and put it in USB storage mode. AstroNav MC finds it automatically.
3. **Fly and replay.** Configure your Nano under **Settings**, then open or import your flight logs under **Flights** to replay them.

The [AstroNav MC software manual](https://wiki.youpspace.com/software/astronav-mc/) explains every screen in detail.

> [!WARNING]
> The AstroNav Nano can control ignition and deployment hardware. Read the [safety documentation](https://wiki.youpspace.com/) before you connect a battery, E-match, or other pyro hardware. Keep **Fire apogee pyro** disabled unless your recovery system is connected and configured for that output.

## More information

<details>
<summary><b>System requirements</b></summary>

- **Windows:** Windows 10 or 11 (64-bit), with Microsoft Edge WebView2 (included in current Windows versions)
- **Linux:** a 64-bit (x86_64) distribution from 2022 or newer, such as Ubuntu 22.04, Debian 12, or Fedora 36, with WebKitGTK 4.1. To run the AppImage on Ubuntu 24.04 or newer, install `libfuse2t64` first.
- An AstroNav Nano with a USB cable, to configure the device or read new logs. Imported flights work without a device.
- For the video overlay export: FFmpeg. On Windows, install it with `winget install Gyan.FFmpeg`; on Linux, install the `ffmpeg` package.

</details>

<details>
<summary><b>Updates</b></summary>

AstroNav MC checks this repository for new versions and shows a banner when an update is available. Updates are signed and verified before installation. The Windows installer and the Linux AppImage update themselves. If you installed the `.deb` or `.rpm` package, download the new package from the latest release and install it over the old one. You can turn off automatic update checks under **Settings → Application**.

</details>

<details>
<summary><b>Privacy</b></summary>

AstroNav MC only contacts GitHub, for two things: to check this repository for app updates (you can turn this off under **Settings → Application**), and, while a Nano is connected, to check for new AstroNav Nano firmware. Firmware is only downloaded after you confirm. Your flight logs, settings, and recovery copies are stored only on your computer.

Discord activity is off by default. If you turn it on, the app talks only to the Discord app on your computer. Discord then shows the AstroNav logo, which it loads from GitHub, and a link to this page.

</details>

<details>
<summary><b>FAQ</b></summary>

**My Nano is not detected.**
Make sure the Nano is in USB storage mode and that your computer has mounted it. On Linux, open the drive once in your file manager if your desktop does not mount USB drives automatically. Check the [troubleshooting guide](https://wiki.youpspace.com/) for more steps.

**Can I use AstroNav MC without a Nano?**
Yes. Flights that you imported before stay available in the local library.

</details>

## Build from source

You need Node.js 24 or newer, Rust stable and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
git clone https://github.com/YoupSpace/astronav-mc.git
cd astronav-mc
npm install
npm run tauri dev
```

The [development guide](docs/development.md) covers the Linux packages, running without a Nano, the checks and the architecture.

## Contributing

Report bugs and ideas in the [issues](https://github.com/YoupSpace/astronav-mc/issues). Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request. Report security problems privately, as described in the [security policy](SECURITY.md).

## Support

Read the [troubleshooting guide](https://wiki.youpspace.com/) first. For other questions, email [youpspace@outlook.com](mailto:youpspace@outlook.com) or use the [support page](https://youpspace.com/support/).

## License

AstroNav Mission Control is licensed under the [GNU General Public License v3.0](LICENSE). You may use, change and share it. If you distribute a changed version, you must publish its source under the same license. The app comes without any warranty.

The license does not cover the names "YoupSpace" and "AstroNav" or their logos. Give a modified version its own name and logo, and do not present it as an official YoupSpace product.

[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) lists the bundled open-source components and their licenses. Versions before v0.6.0 keep the license they were released with.

<br>

<div align="center">

[Website](https://youpspace.com) · [Wiki](https://wiki.youpspace.com/) · [Manual](https://wiki.youpspace.com/software/astronav-mc/) · [AstroNav Nano](https://youpspace.com/astronav-nano/) · [Shop](https://youpspace.com/shop/) · [Contact](https://youpspace.com/contact/)

Copyright © 2026 [YoupSpace](https://youpspace.com)

</div>
