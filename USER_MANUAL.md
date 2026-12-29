# AstroNav Mission Control user manual

This manual explains every screen of Mission Control: how to set up an AstroNav Nano, review and keep its flights, and put telemetry on a launch video.

Mission Control works with the files on the Nano over USB. It does not show live telemetry. It uses the internet only to check for and download updates of the application and the Nano firmware.

**Contents**

- [Connect the Nano](#connect-the-nano)
- [Eject the Nano](#eject-the-nano)
- [Overview](#overview)
- [Settings](#settings)
- [Flights](#flights)
- [Replay](#replay)
- [Overlay studio](#overlay-studio)
- [Update the Nano firmware](#update-the-nano-firmware)
- [Update Mission Control](#update-mission-control)
- [Solve problems](#solve-problems)

## Connect the Nano

1. Connect the Nano with USB and put it in USB storage mode.
2. Start Mission Control. It finds the Nano when its drive is mounted. On Linux, open the drive once in your file manager if your desktop does not mount USB drives automatically.
3. Check the top right of the window. It shows the model and the serial number of the Nano.

| Top right | Meaning |
|---|---|
| Model and serial number | The Nano is connected and healthy |
| **Warning**, **Critical** or **Health unknown** | The Nano is connected and reports this health |
| **Settings not applied yet** | You saved settings; [eject the Nano](#eject-the-nano) to apply them |
| **Select device** | More than one Nano is connected; choose one on **Overview** |
| **Ejected**, **Safe to unplug** | You can disconnect the Nano |
| **No device** | No Nano was found |

Without a Nano you can still open the flights in your local library.

> [!IMPORTANT]
> Keep the Nano connected while you save settings, import or delete a flight, or update the firmware.

## Eject the Nano

Select **Eject** at the top right before you unplug the Nano. The Nano applies saved settings only after an eject. The button then says **Eject to apply**.

- With unsaved changes on **Settings**, Mission Control asks first. Select **Keep editing** to go back, or **Eject anyway** to lose the changes.
- **Eject** does not run during a settings save, flight import, video export or firmware update. Let that finish first.
- If another program has a file open on the drive, nothing is ejected. Close the file and try again.
- On Linux, **Eject** uses udisks (`udisksctl` and `gdbus`), which most desktop distributions include.

You can also use the eject command of your operating system.

## Overview

The left panel shows the Nano: its serial number, firmware version, health, sensor checks and input voltage. The 3D model follows your mouse. It does not show the real position of the board.

The slides next to it move on by themselves and wait while your mouse is on them. Use the arrows or dots to choose one. A slide only appears when there are flights for it.

| Slide | Shows |
|---|---|
| **Next flight** | What the Nano expects with its current settings: launch detection, speed, altitude range and pyro. This is a sketch, not a simulation. |
| **Highest flight** | The highest flight on the Nano or in the local library, with its altitude curve |
| **Altitude per flight** | The last eight flights, with the highest and average altitude of all flights |
| **Estimates against flights** | How far each flight was from its altitude estimate, and how many stayed inside the margin |

**Last flight** at the bottom shows the altitude, top speed, burn time and flight time of the newest log on the Nano.

## Settings

The first tab has the settings of the connected Nano. The **Application** tab has the settings of Mission Control.

### Change the settings of the Nano

1. Change the values. Select a setting to read what it does and which values it allows. The **Next flight** drawing changes with you.
2. Select **Save changes**. The button appears when something changed, and stays disabled while a value is not valid.
3. Select **Eject to apply** at the top right.

**Reset changes** brings back the values of the Nano. You can type decimals with a period or a comma. Mission Control keeps a copy of the old `Settings.ini` on your computer, and reads the file back after each save.

> [!NOTE]
> The **Application** tab does not keep unsaved settings of the Nano. Save them before you switch tabs.

**Estimate**

| Setting | What it does | Allowed |
|---|---|---|
| Estimated altitude | The altitude you expect | 0 to 100000 m |
| Altitude margin | How far the flight may differ from that altitude | 0 to 1000 m |
| Estimated speed | The top speed you expect | 0 to 3000 m/s |
| Speed margin | How far the flight may differ from that speed | 0 to 1000 m/s |

**Launch and recovery**

| Setting | What it does | Allowed |
|---|---|---|
| Launch threshold | The acceleration that counts as a launch | 1.15 to 4 g |
| Fire apogee pyro | Turns on the pyro output at apogee | Enabled, Disabled |
| Minimum pyro height | The pyro never fires unless the rocket climbed at least this high | 5 to 10000 m |
| Pyro delay after apogee | How long the pyro waits after apogee | 0 to 10 s |

> [!WARNING]
> Enable **Fire apogee pyro** only when your recovery system is connected to the output and set up for it.

- **Minimum pyro height** protects people who handle an armed rocket: when a bump looks like a launch, the pyro still cannot fire near the ground. A value below 5 m is set back to 5 m.
- **Pyro delay after apogee** lets a fast rocket slow down, so the parachute is less likely to tear. The rocket falls during the delay. If it is below the minimum pyro height when the delay ends, the pyro does not fire. Keep the delay short on low flights.

**Board**

| Setting | What it does | Allowed |
|---|---|---|
| Rocket name | A name that goes into every flight log | Up to 24 characters, without `; # = [ ] "` and `\` |
| Status LED brightness | How bright the status LEDs are | 1 to 100% |
| Status LEDs | Which status LEDs the board uses | Both, LED 1, LED 2, Off |

With **Off** the board shows no light at all, also when it is armed or something is wrong. A Nano with one LED offers only **On** and **Off**.

Settings that the firmware on your Nano does not support are not shown.

### Estimate the altitude and speed

Select **Help me estimate** when you do not know which values to use.

1. Enter the **Liftoff weight**: the rocket ready to fly, with its motor, in grams.
2. Enter the **Total impulse** of the motor in N·s, from the shop page or data sheet.
3. Optional: open **More accuracy (optional)** and add the average thrust, body diameter, propellant weight and drag. **Where do I find this?** explains each value.
4. Select **Use these values**, and then **Save changes**.

Both margins are 30% of their estimate.

### When the settings changed somewhere else

If something else changed `Settings.ini` after Mission Control read it, saving stops with a conflict. Select **Reload device values**. This replaces your changes with the values of the Nano, so make your changes again and save.

### Device details

**Advanced device info** and **Diagnostics** at the bottom of the page show everything the Nano reports about itself, such as its firmware, flight count, power mode and the result of each component check. You cannot change these values.

### Application settings

- **Units**: metric (m, m/s, °C) or imperial (ft, ft/s, °F), for everything Mission Control shows. `Settings.ini` and the flight logs stay metric, and switching units never changes a setting. The inputs of the estimate also stay metric.
- **Updates**: check for a new version at each start, or now.
- **Example flights**: show the two [example flights](#example-flights) of YoupSpace, or take them out of your local library.
- **Discord**: show the current page and the name of the flight you replay on your Discord profile.

## Flights

**Flights** lists the logs on the Nano and the flights in your local library in one table. Choose **All**, **On the device** or **Local library** at the top right. A flight that is in both places has one row.

Each row shows where the flight is, its altitude curve, maximum altitude, maximum speed and duration. All curves have the same scale. Select a row to [replay](#replay) the flight.

| Action | What it does |
|---|---|
| **Import** | Copies the flight to the local library. The log stays on the Nano. |
| **Export CSV** | Saves a flight of the local library as a CSV file |
| **Delete** | Deletes the flight. When it is in both places, you choose which copy to delete. |

> [!CAUTION]
> You cannot undo a delete. Import a flight before you delete it from the Nano.

A log that cannot be read shows the reason instead of its numbers. You can only delete it. The other logs still work.

### Example flights

Mission Control comes with two real flights by YoupSpace, on a B4-4 and a C6-5 motor. Use them to try the replay and the overlay studio before your first flight. They are not your flights:

- They have the label **Example** and the text **Flown by YoupSpace, not your flight**.
- They are always below your own flights and do not count in the slides on **Overview**.
- Their estimates belong to another rocket, so the replay has no button to copy them.

You can delete them like any other flight, and Mission Control does not add them again by itself. To remove both at once, or to put them back, use **Example flights** in the [application settings](#application-settings).

## Replay

Select a flight in **Flights** to replay it. The page starts at the beginning of the log and is paused.

### Move through the flight

| Control | What it does |
|---|---|
| Play and pause | Plays the flight from the current moment |
| Restart | Goes back to the start |
| Previous and next arrow | Go to the previous or next flight state, such as boost or descent |
| Timeline | Goes to any moment |
| Speed | Plays at 0.25× to 4× |

### Charts

- **One timeline** shows all charts above each other on one time axis. The current values are on the right. Click or drag in the charts to move through the flight.
- **Separate charts** gives each chart its own panel. Point at a chart to read the exact values.

Use the enlarge button of a chart to see it in a larger window. Vertical lines mark the flight states.

| Chart | Shows |
|---|---|
| Altitude | Height during the flight |
| Velocity | Vertical speed |
| Acceleration | The X, Y and Z axes of the board. X is the long axis, so it shows the thrust of the motor. |
| Rotation rate | How fast the rocket turns about each axis |
| Roll and pitch | Only for logs without gyro data. Reliable only while the rocket is still. |
| Temperature, Pressure | The readings of the barometer |

In **One timeline** you can hide the X, Y or Z line with the checkbox next to its value.

*X, Y flipped: board tail-up* means that the board was mounted upside down. Mission Control turns the lines and the 3D view, so thrust still points up.

**Health bits** is the raw value from the log. Mission Control does not explain it.

### Whole flight

These numbers are about the whole flight, not the current moment:

- **Apogee**: the highest point above the pad.
- **Max speed**: the top speed between launch and apogee.
- **Burn time**: how long the motor burned.
- **Under chute**: the steady speed under the parachute. A high value means that the parachute is too small.

A dash means that the log does not have the value, that the barometer did not see the climb, or that the log stops before the apogee. Below the numbers you see if the height and speed stayed inside the margins of your estimate.

### Rocket in 3D

The rocket turns as it did in the flight. Drag to look from another side, scroll to zoom, and use the enlarge button to fill the window. The colored arrows are the axes of the board: X red, Y green and Z blue. The Nano does not record its position, so the rocket stays in place.

- The rocket turns gray with a warning when the attitude is no longer reliable, for example after a spin above ±4000 °/s.
- **Rocket attitude (approximate)** means that the log comes from firmware before v1.2.9. Mission Control then rebuilds the attitude from fewer measurements, so it misses fast turns.
- Logs without gyro data show a simple 2D rocket with only roll and pitch.

### Checks and analysis

The bar above the charts shows what the Nano checked during the flight. If something went wrong, the bar starts with the worst problem and what it means. Orange needs a look and red is a problem.

Select **Analysis**, or scroll down, for the details:

- **Flight from launch to landing** shows the height with your estimate as a band, and the time, height and speed at launch, burnout, apogee, pyro and landing. Without a **Pyro** row, the replay found no sign in the log that the pyro fired.
- **Next flight** compares the height and speed with the estimates of this flight, and suggests estimates for the next flight with the same rocket and motor. If the flight cannot be compared, you see the estimates that it flew with. **Copy for Settings.ini** copies the values as lines for that file. A speed above the margin needs attention: the Nano can then reject real readings as sensor glitches.
- **Flight computer checks** explains every check, problems first. What you see depends on the firmware that made the log.
- **Data warnings** lists problems in the log, with the row where they occur. The replay still works, but charts can have gaps or strange values there.

| Check | Tells you |
|---|---|
| Pyro | If something stopped the apogee pyro, and what |
| Pyro delay | The delay that was set for this flight |
| Apogee trigger | How the Nano detected apogee |
| Barometer climb | How far the barometer climbed. Below 1 m it did not see the flight. |
| Barometer vent | If the opening of the sensor can be blocked |
| Accelerometer check | If the accelerometer could double-check the barometer |
| 3D attitude | If the attitude stayed reliable, or why not |
| Spin in the climb | How many times the rocket turned about its long axis, and how fast |
| Timing, Battery, Log memory | Missed readings, the lowest battery voltage, and rows that did not fit in the memory |

## Overlay studio

**Overlay studio** puts the telemetry of a flight on your launch video. It uses flights from the local library, so [import](#flights) the flight first, or try it with an [example flight](#example-flights). The video stays on your computer.

> [!IMPORTANT]
> The export needs FFmpeg and FFprobe, which are not part of Mission Control. On Windows, run `winget install Gyan.FFmpeg`. On Linux, install the `ffmpeg` package of your distribution. To use another copy, set `ASTRONAV_FFMPEG_DIR` to the folder with both programs.

1. Select **Choose launch video**, and choose the flight below the preview.
2. Drag the flight until its **Launch** line is on the launch in the video. You can also move the video to the launch and select **Use current video time**, or type the time at **Launch at**.
3. Select play to check the result. The clock counts down with `T-` before the launch and up with `T+` after it.
4. Choose the look under **Appearance**.
5. Select **Export MP4** at the top right.

The export looks the same as the preview. It keeps the resolution, frame rate and sound of your video, and works for landscape and portrait. You can use other pages while it runs.

The launch is the first boost in the log. When a log has no boost, the start of the log counts as the launch.

If the preview cannot play your video directly, Mission Control makes a temporary copy with FFmpeg. The export still uses your original file.

### Appearance

| Option | What it does |
|---|---|
| Rocket name | Follows the name in the flight log until you type your own. **Use the name from the flight log** goes back. |
| Overlay style | **Telemetry card**: a small card in a corner. **Center mission**: large text without a panel. **Mission strip**: a bar at the bottom. **Side rail**: a tall panel at the side. |
| Position | The corner of the video |
| Accent color, Transparency | The color of the accents and how much of the video shows through the panel |
| Checkboxes | Which values are on the video |

**Roll rocket**, **Pitch rocket** and **Yaw rocket** add small rockets that show each angle. Roll and pitch are reliable only while the rocket is still, and approximate during the flight. Yaw starts at 0 at the launch and drifts a few degrees. It needs a log from firmware newer than v1.2.4.

## Update the Nano firmware

When a connected Nano has older firmware, the **Device firmware update** window appears.

> [!WARNING]
> Disconnect all pyro hardware before you update. Do not unplug the Nano until the window closes.

1. Unplug all other Raspberry Pi boards. The update does not start while another board is in BOOTSEL mode.
2. Select **Update device**. Mission Control downloads and checks the firmware, and then installs it.
3. Wait until the window closes. The Nano restarts and connects again.

If the update stops halfway, the Nano can stay in BOOTSEL mode. Check that no other Raspberry Pi board is connected, and then select **Install to bootloader drive** to finish.

Select **Later** to skip the update for now.

## Update Mission Control

A message appears above the page when a new version is available. Select **Install** to update. You can turn off the check at each start in **Settings**, **Application**.

**About** at the bottom left has the version, the licenses, and links to the wiki, support and source code.

## Solve problems

| Problem | What to do |
|---|---|
| **No flight computer connected** | Put the Nano in USB storage mode and connect it again. Check that your file manager shows its drive. |
| An action failed | Read the message, check that the Nano is still connected, and try again. |
| Saved settings do nothing | Select **Eject to apply**. The Nano applies settings only after an eject. |
| Saving reports a conflict | See [When the settings changed somewhere else](#when-the-settings-changed-somewhere-else). |
| A log cannot be read | Read the reason in its row in **Flights**. |
| **The interface encountered an error** | Select **Reload application**. |

The diagnostics log shows why Mission Control did not accept a drive as a Nano. Add it when you report a problem:

- **Windows:** `%APPDATA%\com.astronav.missioncontrol\logs\discovery.log`
- **Linux:** `~/.local/share/com.astronav.missioncontrol/logs/discovery.log`
