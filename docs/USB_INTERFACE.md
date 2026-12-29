# AstroNav Nano USB interface

What the Nano writes to its USB drive and how AstroNav Mission Control reads it. Checked against
firmware v1.3.1. Keys and columns marked with a version are missing on older firmware.

## USB drive

The drive appears when the board is powered from USB. It disconnects when the user ejects it, or
when `EXITUSB`, `FLIGHT` or `ARM` is sent over the serial port. The board then reads `Settings.ini`
and goes to flight mode.

| Path | Contents | Mission Control |
| --- | --- | --- |
| `Settings.ini` | Settings, device identity and health | Edits `[settings]`, reads the rest |
| `Howto.txt` | Instructions for the user | Read-only |
| `Website.url` | Windows internet shortcut | Read-only |
| `logs/Flight_<number>.csv` | One log per flight; the flight number has at least 8 digits | Read-only |

## `Settings.ini`

Plain INI text. Lines that start with `;` or `#` are comments. The sections come in this order:
`[files]`, `[settings]`, `[profile]`, `[otp]`, `[debug]`, `[checks]`, `[storage]`.

- Booleans are `TRUE` or `FALSE`, decimals use a dot, and hex values have no `0x`.
- Treat a missing key as unknown, not as an error.
- Keep unknown keys and sections when you change the file. The firmware does not: it rewrites the
  whole file and keeps only the keys it knows.

### `[files]`

| Key | Value |
| --- | --- |
| `SETTINGS_FILE` | `Settings.ini` |
| `HOWTO_FILE` | `Howto.txt` |
| `WEBSITE_FILE` | `Website.url` |
| `LOG_DIRECTORY` | `/logs` |
| `LOG_PATTERN` | `Flight_*.csv` |

### `[settings]`

The only section a user edits.

| Key | Accepted by the firmware | Default | Meaning |
| --- | --- | --- | --- |
| `ESTIMATED_HEIGHT_M` | 0 to 100000 | 120 | Expected peak height |
| `HEIGHT_MARGIN_M` | 0 to 100000 | 20 | Margin on the expected height |
| `ESTIMATED_SPEED_MPS` | 0 to 3000 | 35 | Expected top speed |
| `SPEED_MARGIN_MPS` | 0 to 3000 | 8 | Margin on the expected speed |
| `LAUNCH_THRESHOLD_G` | 1.15 to 4.00 | 1.35 | Acceleration that counts as launch |
| `FIRE_PYRO_APOGEE` | `TRUE`, `FALSE` | `TRUE` | Fire the pyro at apogee |
| `MIN_PYRO_FIRE_HEIGHT_M` (v1.2.0) | 5 to 10000 (from 0 before v1.2.6) | 5 | Height above the launch point below which the pyro never fires |
| `APOGEE_PYRO_DELAY_S` (v1.2.9) | 0 to 10 | 0 | Seconds from apogee to the pyro. The minimum height is checked again after the delay |
| `LED_BRIGHTNESS_PCT` (v1.2.9) | 1 to 100 | 16 | Status LED brightness, scaled per board so a value looks the same on each |
| `LED_MODE` (v1.2.9) | `BOTH`, `LED1`, `LED2`, `OFF` | `BOTH` | Which status LEDs work. A board with one LED uses it for every mode except `OFF` |
| `ROCKET_NAME` (v1.2.9) | Up to 24 printable ASCII characters, except `; # = [ ] "` and `\` | empty | Name written in each flight log |

The firmware does not clamp values. When it reads the file:

- A number that is invalid or out of range becomes the default.
- An unknown `FIRE_PYRO_APOGEE` becomes `FALSE`, and an unknown `LED_MODE` becomes `BOTH`.
- A `ROCKET_NAME` loses the characters that are not allowed and is cut to 24 characters.
- A missing key is added with its default.

Mission Control is stricter. It refuses to save a value the firmware would change, and it limits
both margins to 1000. It hides settings that the file does not have, and it offers only On and Off
for `LED_MODE` when `BOARD_STATUS_LEDS` is 1.

### `[profile]`

| Key | Value |
| --- | --- |
| `MAGIC` | `50455246` |
| `VERSION` | Full firmware version, `V<major>.<minor>.<patch>_<commits since tag>_<commit>`. Very old firmware wrote `1` |
| `CURRENT_FIRMWARE_VERSION` | Same as `VERSION`. Mission Control reads this key first |
| `SERIAL_NUMBER` | Up to 19 characters |
| `FLASH_STAMP` | Production time from the one-time memory, `HH:MM:SS DD-MM-YYYY`. Same as `LAST_FLASH_STAMP` when that memory is empty |
| `LAST_FLASH_STAMP` | Build time of the current firmware |
| `FLIGHT_COUNT`, `LOG_COUNT` | Whole numbers |
| `MAX_FLIGHT_ALTITUDE_M`, `MAX_FLIGHT_SPEED_MPS` | Records over all flights |
| `LAST_FLIGHT_ALTITUDE_M`, `LAST_FLIGHT_SPEED_MPS` | Values of the last flight, can be negative |
| `CHECKSUM` | 8 hex digits |

### `[otp]`

Identity stored once in the chip's one-time memory, plus the detected board. Mission Control reads
only `BOARD_STATUS_LEDS`.

| Key | Value |
| --- | --- |
| `OTP_READ_OK`, `OTP_PAYLOAD_VALID` | Boolean |
| `BOARD_HARDWARE` | `<major>.<minor>` or `unknown` |
| `BOARD_FLASH_CHIP` | Name of the flash chip |
| `BOARD_STATUS_LEDS` (v1.2.9) | Number of status LEDs |
| `OTP_HARDWARE_MATCHES_BUILD`, `OTP_BLANK`, `OTP_WRITE_BLOCKED`, `OTP_MAGIC_VALID`, `OTP_PROGRAMMED_THIS_BOOT`, `OTP_PROFILE_MATCHES_CURRENT_BUILD`, `OTP_OFFICIAL_SIGNATURE` | Boolean |

<details>
<summary>Keys that are only present when the one-time memory can be read</summary>

| Key | Value |
| --- | --- |
| `OTP_MAGIC_HEADER`, `OTP_WARRANTY_SIGNATURE` | 8 hex digits |
| `OTP_MANUFACTURER_ID`, `OTP_PRODUCT_ID`, `OTP_SERIAL_NUMBER` | Text |
| `OTP_HARDWARE_MAJOR`, `OTP_HARDWARE_MINOR` | Whole numbers |
| `OTP_PRODUCTION_DATE`, `OTP_PRODUCTION_SECOND`, `OTP_PRODUCTION_TIMESTAMP` | Production moment; the timestamp is `<date>-<second>` |
| `OTP_FIRST_FIRMWARE_VERSION`, `OTP_INITIAL_FIRMWARE` | First firmware, as full version and as `<major>.<minor>.<patch>` |
| `CURRENT_FIRMWARE_VERSION`, `CURRENT_FLASH_STAMP` | Same as `CURRENT_FIRMWARE_VERSION` and `LAST_FLASH_STAMP` in `[profile]` |
| `OTP_FIRST_FIRMWARE_MATCHES_CURRENT` | Boolean |

</details>

### `[debug]`

| Key | Value |
| --- | --- |
| `FAULT_REASON` | Text, or `none` |
| `RUNTIME_MODE` | `flight` or `usb-storage` |
| `STATE` | `boot`, `calibrating`, `idle`, `storage`, `armed`, `boost`, `coast`, `descent`, `landed` or `fault`. Before v1.2.0, `pyro` instead of `descent` |
| `POWER_MODE` | `Unknown`, `USB`, `1S LiPo` or `2S LiPo` |
| `VIN_VOLTAGE` | Volts |
| `HEALTH_BITS` | 0 to 255, see below |
| `HEALTHY` | Boolean |

A bit in `HEALTH_BITS` is 1 when the part works:

| Bit | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Part | Core tick | Heap | SPI | IMU identity | IMU settings | IMU data | Barometer | Flash file system |

### `[checks]`

| Key | Value |
| --- | --- |
| `CORE_TICK_OK`, `HEAP_OK`, `SPI_OK`, `IMU_WHOAMI_OK`, `IMU_CONFIG_OK`, `IMU_STREAM_OK`, `BARO_OK`, `FLASH_FS_OK`, `USB_STORAGE_OK`, `VIN_OK` | `TRUE` when the part works |
| `WARNING`, `CRITICAL`, `LOW_BATTERY` | `TRUE` when there is a problem |
| `MIN_BATTERY_V` | Lowest battery voltage since power-on, without the dip while the pyro fires |
| `PYRO_MIN_BATTERY_V` | Lowest battery voltage while the pyro fired |

### `[storage]`

Written from v1.2.0. The first three keys are missing when the file system cannot be read.

| Key | Value |
| --- | --- |
| `STORAGE_TOTAL_KB`, `STORAGE_FREE_KB` | Kilobytes |
| `ESTIMATED_LOG_SECONDS_FREE` | Seconds of flight that still fit |
| `LAST_LOG_STATUS` | `none`, `ok`, `open_failed` or `truncated_storage_full` |

## Flight logs

A log starts with `#` comment lines, then has one header row and 20 data rows per second. Columns
are separated by semicolons.

Find columns by name, because new firmware adds columns.

### Columns

| Column | Value |
| --- | --- |
| `counter` | Sample number |
| `ms` | Milliseconds since boot |
| `state`, `power` | Same values as `STATE` and `POWER_MODE` |
| `pyro` | `1` from the moment the pyro fires until the end of the log, otherwise `0` |
| `ax_g`, `ay_g`, `az_g` | Acceleration in g |
| `gx_dps`, `gy_dps`, `gz_dps` | Rotation in degrees per second |
| `temp_c`, `pressure_hpa`, `battery_v` | Temperature, air pressure and battery voltage |
| `altitude_m`, `vertical_velocity_mps` | Height and vertical speed |
| `roll_deg`, `pitch_deg` | Angles from the accelerometer, only right at rest |
| `estimated_apogee_drop_m` | Drop below the peak that the firmware expects at apogee detection |
| `actual_apogee_drop_m` | Drop below the highest point so far |
| `apogee_drop_error_m` | Actual drop minus estimated drop |
| `health_bits` | Same as `HEALTH_BITS` |
| `baro_rejected` (v1.2.0) | `1` when the firmware ignored this barometer reading |
| `yaw_deg` (v1.2.5) | Turn about the board's Z axis since launch. It drifts |
| `att_valid` (v1.2.9) | `1` when the gyro orientation can be trusted |
| `tilt_deg` (v1.2.9) | Angle from vertical: 0 is straight up |
| `tilt_dir_deg` (v1.2.9) | Direction of the tilt, relative to the pad. Not a compass direction |
| `spin_deg` (v1.2.9) | Turn about the rocket's long axis since launch, -180 to 180 |
| `q_w`, `q_x`, `q_y`, `q_z` (v1.2.9) | Orientation as a quaternion, board to world, with Z up |

The columns from `tilt_deg` on are empty until the firmware knows the orientation.

### Comment lines

The first lines give the flight number, rocket name, boot time and number of samples:

```text
# AstroNav Nano Flight Log
# Flight Number: 3
# ROCKET_NAME=Falcon
# Boot Time Ms: 1200
# Samples: 640
```

Then come `# KEY=value` lines. A value can be `none`. Older firmware writes fewer keys.

| Key | Value |
| --- | --- |
| `MAX_ALTITUDE_M`, `MAX_SPEED_MPS`, `MAX_ACCEL_G`, `MAX_BATTERY_V` | Highest values of the flight |
| `MIN_BATTERY_V`, `PYRO_MIN_BATTERY_V` | Same as in `[checks]` |
| `LOW_BATTERY` | `YES` or `NO` |
| `ESTIMATED_APOGEE_DROP_M`, `ACTUAL_APOGEE_DROP_M`, `APOGEE_DROP_ERROR_M` | Same as the columns, at the last sample |
| `DETECTED_APOGEE_M`, `DETECTED_APOGEE_MS`, `APOGEE_DROP_FROM_PEAK_M` | Height, time and drop when the firmware detected apogee |
| `BARO_CLIMB_M` | Peak height above the launch point |
| `APOGEE_TRIGGER` | `none`, `velocity`, `drop`, `peak_hold`, `baro_descent` or `baro_override` |
| `LAUNCH_ALTITUDE_M` | Height of the launch point |
| `MIN_PYRO_FIRE_HEIGHT_M`, `APOGEE_PYRO_DELAY_S` | Settings used in this flight |
| `PYRO_BLOCKED_REASON` | `none`, `disabled`, `no_apogee`, `delay_pending`, `baro_unreliable`, `baro_no_climb`, `below_min_height`, `no_inertial_climb` or `below_min_height_after_delay` |
| `SAMPLE_GAPS`, `FAST_IMU_TICKS`, `FAST_IMU_GAPS`, `FAST_IMU_READ_FAILS`, `FAST_IMU_TICK_MAX_US`, `LOOP_MAX_US` | Timing measurements |
| `ATTITUDE` | `valid`, or why not: `not_levelled`, `no_gyro_lpf`, `bias_unverified`, `stale_level`, `gyro_limit` or `gap` |
| `INERTIAL_PEAK_CLIMB_MPS`, `INERTIAL_PEAK_CLIMB_PAD_AXIS_MPS` | Highest climb speed from the accelerometer, with the gyro orientation and along the launch axis |
| `INERTIAL` | `trusted`, or why not: `gap` or `accel_clipped` |
| `LANDING_TRIGGER` | `none`, `imu_baro`, `baro_only`, `imu_only` or `timeout` |
| `BARO_REJECTED_SAMPLES` | Number of ignored barometer readings |
| `BARO_SEALED` | `NO`, or `YES (<n> hPa/K on the pad)` when the barometer seems closed off from outside air |
| `PYRO_AT_APOGEE_ENABLED` | Boolean |
| `RAM_DROPPED_SAMPLES` | Samples lost because the memory was full |
| `ESTIMATED_HEIGHT_M`, `HEIGHT_MARGIN_M`, `ESTIMATED_SPEED_MPS`, `SPEED_MARGIN_MPS` | Settings in this flight |

### Long flights

A flight that does not fit in memory is written in parts from v1.2.0. The lines at the top then hold
early values, and `# Samples:` has text instead of a number. After the last row, the same keys follow
with the prefix `FINAL_`, for example `# FINAL_MAX_ALTITUDE_M=512.30`. Use the `FINAL_` values when
they exist. The estimates and margins are not repeated.

`FINAL_SAMPLES` is the number of samples, and `FINAL_STORAGE_DROPPED_SAMPLES` is how many did not fit
on the drive. A short flight that does not fit ends with `# STORAGE_FULL: <n> samples could not be saved`.

## Firmware updates

Mission Control can install firmware from the GitHub releases of `YoupSpace/AstroNav-Nano`.

- Releases are tagged `v<major>.<minor>.<patch>` and carry one `.uf2` asset. Mission Control only offers a release whose asset has a GitHub `sha256` digest, and compares the tag with the `<major>.<minor>.<patch>` part of the device version. A device whose version cannot be parsed is never offered an update.
- UF2 blocks use the RP2350 family ID `0xE48BFF59`; Mission Control rejects images for other families.
- USB identity: the firmware enumerates as VID `0x2E8A`, PID `0x000F`, product `Pico 2`. The USB serial number is not `SERIAL_NUMBER` from `Settings.ini`, so Mission Control cannot tell two Raspberry Pi boards apart and refuses to update while more than one is connected.
- Entering the bootloader: Mission Control opens the Nano's USB serial port at 1200 baud and closes it. This reset is provided by the Arduino-Pico core the firmware is built on, not by the firmware source. Mission Control then waits for the Nano's drive to disappear.
- Flashing: Mission Control writes the image to the RP2350 bootloader volume that appeared after the reset, recognised by `RP2350` in its `INFO_UF2.TXT`. The bootloader reboots into the new firmware once it has every block; the Nano's drive returns after the firmware has initialised its sensors and file system, with no fixed delay.
