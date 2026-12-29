# Interface design

How the interface of AstroNav Mission Control is organized and styled. Read this before you change a
screen.

## Page structure

- Every page has one `h1`: the name of the page in the sidebar. The replay uses the flight's file
  name instead.
- Nothing goes above the `h1`: no label, category or number. The same goes for section titles.
- Add a line below the title only when it tells the user something the page does not show.
- Tabs, filters and the main action of a page go to the right of the title, on the same line.
- Each panel starts with an `h2`. Use `h3` only inside a panel, and do not skip a level.
- Show each value once per page. The top bar already shows the connected device and its health.
- The device and **Eject** are one control in the top bar. **Eject** is only highlighted when saved settings wait for it.
- An empty page says why it is empty and offers the next step.
- Overview, the replay and Overlay studio fill the window. Every other page is as short as its content allows, so the user
  scrolls less.
- **Next flight**, on Overview and Settings, is one drawing (`src/nextFlight/NextFlight.tsx`). It shows what
  the settings mean and must never suggest that a flight is safe. A setting without a valid value is
  named as such.
- The slides on Overview start at **Next flight** and move on every 8 seconds. They wait while the mouse or the keyboard
  focus is on them, so a number does not disappear while the user reads it, and they never move alone with
  `prefers-reduced-motion`. A slide without data is left out.
- Flights lists each flight once, with the places that have a copy. All altitude curves use one height scale.
- The example flights by YoupSpace must never look like flights of the user. Name the owner wherever one is shown, and
  leave them out of every total or comparison.
- The replay has all charts on one time axis with one cursor, and the 3D view next to them. A chart can be
  enlarged. The bar above the charts gives the verdict of the flight
  computer: a problem such as a blocked pyro must be visible without a click. What the user reads once per flight is in
  the analysis below the charts. That part may repeat values from the bar and the 3D view.
- **Separate charts** in the replay gives each chart its own panel and time axis, two on a row. The 3D view, the
  numbers and the estimates stay on the right in both layouts. The app remembers the chosen layout. A new chart or
  value must work in both.
- Overlay studio shows the video and the flight on one time scale. The user drags the flight, or uses the arrow
  keys, to put the launch of the log on the launch in the video.
- The explanation of a setting is in one panel next to the form and follows the focus. The drawing above it fills the
  height that is left, so both columns end at the same line.
- A loading page shows its title and fixed labels at once, with a skeleton in the size of the content
  that is still loading. The skeletons are in `src/components/skeletons.tsx`; change them together with
  the page.
- A button that cannot do anything yet is hidden, unless it shows the user what the page is for, such as
  **Export MP4**. The save bar in Settings appears only when there is something to save.

## Words

| Use | For | Not |
| --- | --- | --- |
| Local library | Flights imported to this computer | Local files, archive |
| Flight computer | The connected device, in general text | Vehicle, unit |
| On the device | Flight logs on the flight computer | Remote, unsynced |
| Flight | One recorded log and its replay | Mission |

Titles name what is there ("Launch point"), without slogans. Titles, labels and buttons use sentence
case.

## Color

All colors come from `src/styles/tokens.css`. The app has one dark theme.

| Token | Use |
| --- | --- |
| `--bg-primary`, `--surface`, `--surface-raised` | Page, panel, control |
| `--text-primary`, `--text-secondary`, `--text-tertiary` | Values and titles, explanations, small labels |
| `--accent` | The primary action and the current location |
| `--success`, `--warning`, `--critical` | State only, always next to a word |

Text needs a contrast of at least 4.5:1 on the surface behind it. The three text tokens pass on all
three backgrounds.

Charts and the 3D view draw the board axes in the same colors: X red, Y green, Z blue.

## Type and shape

- The system font (`Segoe UI Variable`, then `system-ui`). Monospace is for serial numbers, file
  content and running times.
- Text is at least 12 px (`0.75rem`), in charts too. Explanations and form text are 13 px (`0.8125rem`).
- Numbers use tabular figures and show their unit in a smaller size, but not below 12 px.
- A box is as high as its content needs. A row with one label and one value or control stays on one line.
- Only labels of values and badges are in capitals, with a letter spacing of at most `0.04em`.
- Panels have a radius of `--radius-panel`, controls `--radius-control`.
- Only elements that float over the page, such as dialogs and the playback bar, have a shadow.

## Motion

Motion shows a change of state and lasts under 0.3 seconds. Entry animations are in
`src/styles/motion.css`; hover and press transitions are with the component.

| Change | Motion |
| --- | --- |
| Another page, an opened section, the flight list | Rises 6 px and fades in |
| A message, a warning or an explanation | Drops 6 px and fades in |
| Content that replaces a skeleton | Fades in from half visible |
| A dialog or the enlarged 3D view | Grows from 97% while the backdrop fades in |
| Another slide on Overview | Pushes the slide before it out, in the direction of the arrow |
| A pressed button | Shrinks to 97% |

- Animate only `transform` and `opacity`. Hover and selection may also change color.
- Charts, drawings and values appear at once, and the content of a tab does too, except the flight list.
- Nothing repeats, except the pulse of a skeleton and the slides on Overview.
- Everything still works without motion: `prefers-reduced-motion` turns it off.

These run longer or are decorative: the slides on Overview (0.42 seconds), the rocket in the sidebar, the
greeting in the top bar, the ring around the status dot when a device connects, and the Nano on Overview,
which turns into place once per connection and follows the mouse while you point at it.
