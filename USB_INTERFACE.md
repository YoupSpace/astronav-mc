# AstroNav Nano USB Interface Specification

## Purpose

- The device exposes a USB mass-storage view for the PC application.
- The PC application should read the combined settings file, the how-to text file, the website shortcut, and the flight logs.
- File names use mixed case, not all caps.

## USB mode behavior

- USB storage is enabled when the board is powered from USB and has not been forced back into flight mode.
- The device can leave USB mode when the user safely ejects the drive or sends EXITUSB over the serial port.
- The PC software should expect the drive to disconnect after exit from USB mode.

## Root files

- `Settings.ini`
- `Howto.txt`
- `Website.url`
- `logs/`

## `Settings.ini` layout

- This is the single combined INI file for the device.
- The PC software should parse it as plain INI text with section headers.
- Sections:
  - `[files]` exposes canonical file names and log locations.
  - `[settings]` contains user-editable flight tuning values.
  - `[profile]` contains stored device identity and flight summary data.
  - `[debug]` contains live health summary and runtime state.
  - `[checks]` contains detailed component health checks and warning/critical flags.

## `Settings.ini` keys

### `[files]`

- `SETTINGS_FILE = Settings.ini`
- `HOWTO_FILE = Howto.txt`
- `WEBSITE_FILE = Website.url`
- `LOG_DIRECTORY = /logs`
- `LOG_PATTERN = Flight_*.csv`

### `[settings]`

- `ESTIMATED_HEIGHT_M`: float, expected meters, practical range 0.0 and up.
- `HEIGHT_MARGIN_M`: float, meters, clamped in firmware to 0.0 to 1000.0.
- `ESTIMATED_SPEED_MPS`: float, meters per second, practical range 0.0 and up.
- `SPEED_MARGIN_MPS`: float, meters per second, clamped in firmware to 0.0 to 1000.0.
- `LAUNCH_THRESHOLD_G`: float, g-force threshold, clamped in firmware to 1.15 to 4.00.
- `FIRE_PYRO_APOGEE`: boolean, `TRUE` or `FALSE`, enables the apogee pyro pulse.
- `MIN_PYRO_FIRE_HEIGHT_M`: float, meters above the launch point the rocket must climb before the pyro may fire, clamped in firmware to 5.0 to 10000.0 from v1.2.6 (0.0 to 10000.0 before), default 5.0. A value below 5.0 is rejected by firmware v1.2.6 and later, and the PC application never writes one. Older firmware does not write this key; the PC application then hides the setting and leaves the file without it.
- `LED_BRIGHTNESS_PCT`: integer, status LED brightness in percent, 1 to 100, default 16. Firmware scales it per board revision so the same value looks equally bright on the Nano v1.1 and v1.2. Optional: firmware that does not write it gets no LED section in the PC application.
- `LED_MODE`: `BOTH`, `LED1`, `LED2` or `OFF`, default `BOTH`. Case is ignored on read; the PC application writes upper case. Firmware reads an unknown value as `BOTH`; the PC application refuses to save one. On a board with one LED every value except `OFF` uses that LED, and the PC application offers only On and Off (it reads the LED count from `[otp]` `BOARD_STATUS_LEDS`; without that key it offers all four). Optional, like `LED_BRIGHTNESS_PCT`.
- `APOGEE_PYRO_DELAY_S`: float, seconds from detected apogee to the pyro, 0.0 to 10.0, default 0.0. After the delay the firmware fires only if the rocket is still `MIN_PYRO_FIRE_HEIGHT_M` above the launch point. Optional.
- `ROCKET_NAME`: text, up to 24 printable ASCII characters except `; # = [ ] "` and `\`, default empty. The firmware removes other characters, trims spaces and cuts longer names; the PC application reads the value the same way and refuses to save a name the firmware would change. Written in each flight log as `# ROCKET_NAME=`. Optional.

### `[profile]`

- `MAGIC`: 32-bit hex value, expected `50455246`.
- `VERSION`: string, the full firmware build version, for example `V1.1.3_0_68fd043` (`V<major>.<minor>.<patch>_<commits since tag>_<commit sha>`). The `<major>.<minor>.<patch>` part matches the firmware release tag. Older firmware wrote the integer `1` here.
- `CURRENT_FIRMWARE_VERSION`: string, same format as `VERSION`. The PC application prefers this key and falls back to `VERSION`.
- `SERIAL_NUMBER`: string, up to 19 visible characters plus the null terminator in firmware.
- `FLASH_STAMP`: string, up to 23 visible characters plus the null terminator in firmware.
- `FLIGHT_COUNT`: unsigned integer, 0 to 4294967295.
- `LOG_COUNT`: unsigned integer, 0 to 4294967295.
- `MAX_FLIGHT_ALTITUDE_M`: float, meters, 0.0 and up.
- `MAX_FLIGHT_SPEED_MPS`: float, meters per second, 0.0 and up.
- `LAST_FLIGHT_ALTITUDE_M`: float, meters, may be negative during descent.
- `LAST_FLIGHT_SPEED_MPS`: float, meters per second, may be negative during descent.
- `CHECKSUM`: 32-bit hex value, 8 uppercase hex digits in firmware output.

### `[debug]`

- `FAULT_REASON`: string, free text or `none`.
- `RUNTIME_MODE`: string, expected values `flight` or `usb-storage`.
- `STATE`: string, expected values `boot`, `calibrating`, `idle`, `storage`, `armed`, `boost`, `coast`, `pyro`, `landed`, or `fault`.
- `POWER_MODE`: string, expected values `Unknown`, `USB`, `1S LiPo`, or `2S LiPo`.
- `VIN_VOLTAGE`: float, volts, expected around 0.0 to 8.4 depending on supply.
- `HEALTH_BITS`: unsigned integer bitfield, 0 to 255.
- `HEALTHY`: boolean, `TRUE` or `FALSE`.

### `[checks]`

- `CORE_TICK_OK`: boolean, `TRUE` or `FALSE`.
- `HEAP_OK`: boolean, `TRUE` or `FALSE`.
- `SPI_OK`: boolean, `TRUE` or `FALSE`.
- `IMU_WHOAMI_OK`: boolean, `TRUE` or `FALSE`.
- `IMU_CONFIG_OK`: boolean, `TRUE` or `FALSE`.
- `IMU_STREAM_OK`: boolean, `TRUE` or `FALSE`.
- `BARO_OK`: boolean, `TRUE` or `FALSE`.
- `FLASH_FS_OK`: boolean, `TRUE` or `FALSE`.
- `USB_STORAGE_OK`: boolean, `TRUE` or `FALSE`.
- `VIN_OK`: boolean, `TRUE` or `FALSE`.
- `WARNING`: boolean, `TRUE` or `FALSE`.
- `CRITICAL`: boolean, `TRUE` or `FALSE`.

## Value type guide

- Boolean fields use TRUE or FALSE in the current firmware output. A PC UI may also accept 1/0, yes/no, or on/off when editing or importing.
- Integer fields are unsigned unless the field description says signed or may go negative.
- Float fields use decimal numbers with a dot separator.
- Hex fields should be parsed as base 16.
- Strings are plain ASCII text unless the UI layer intentionally supports more.

## `Howto.txt` behavior

- Human-readable instructions for operators and the PC application team.
- Describes how to edit Settings.ini and how to exit USB mode safely.
- Should be treated as read-only by the PC application.

## `Website.url` behavior

- Standard Windows InternetShortcut file.
- Use it as a shortcut target in the UI.

## Logs

- Log files are stored under /logs.
- Each log is CSV and named like Flight_<timestamp>.csv.
- The first row is a header.
- Each row contains:
  - counter: unsigned integer sample counter.
  - ms: unsigned integer milliseconds since boot.
  - state: string from the state list above.
  - power: string from the power mode list above.
  - ax_g, ay_g, az_g: float acceleration values in g.
  - gx_dps, gy_dps, gz_dps: float gyro values in degrees per second.
  - temp_c: float temperature in Celsius.
  - pressure_hpa: float pressure in hPa.
  - altitude_m: float altitude in meters.
  - vertical_velocity_mps: float vertical velocity in meters per second.
  - roll_deg, pitch_deg: float orientation values in degrees.
  - health_bits: unsigned integer bitfield, 0 to 255.
  - pyro_fired: boolean indicating whether the pyro channel has been activated, `True` or `False`.

## Recommended UI parsing rules

- Treat missing optional fields as unknown instead of failing the whole UI.
- Re-read the manifest if file timestamps change.
- Validate booleans, integers, floats, and hex values before using them.
- Use the [files] section to locate the current filenames instead of hard-coding paths.

## PC software integration rules

- Read Settings.ini first to discover the current file names and log directory.
- Treat [settings] as editable and [profile], [debug], and [checks] as read-only.
- Refresh the UI when Settings.ini or any log CSV changes.
- Do not assume uppercase file names.
- Prefer preserving unknown keys and sections when rewriting Settings.ini.

## Firmware updates

The PC application can install firmware from the GitHub releases of `YoupSpace/AstroNav-Nano`.

- Releases are tagged `v<major>.<minor>.<patch>` and carry one `.uf2` asset. The PC application only offers a release whose asset has a GitHub `sha256` digest, and compares the tag with the `<major>.<minor>.<patch>` part of the device version. A device whose version cannot be parsed is never offered an update.
- UF2 blocks use the RP2350 family ID `0xE48BFF59`; the PC application rejects images for other families.
- USB identity: the firmware enumerates as VID `0x2E8A`, PID `0x000F`, product `Pico 2`. The USB serial number is not `SERIAL_NUMBER` from `Settings.ini`, so the PC application cannot tell two Raspberry Pi boards apart and refuses to update while more than one is connected.
- Entering the bootloader: the PC application opens the Nano's USB serial port at 1200 baud and closes it. This reset is provided by the Arduino-Pico core the firmware is built on, not by the firmware source (not yet confirmed on hardware). The PC application then waits for the Nano's drive to disappear.
- Flashing: the PC application writes the image to the RP2350 bootloader volume that appeared after the reset, recognised by `RP2350` in its `INFO_UF2.TXT`. The bootloader reboots into the new firmware once it has every block; the Nano's drive returns after the firmware has initialised its sensors and file system, with no fixed delay.
