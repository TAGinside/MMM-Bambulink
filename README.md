# Bambulink Module for MagicMirror [![License](https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-blue.svg?style=flat)](https://raw.githubusercontent.com/TAGinside/MMM-Bambulink/main/LICENSE)
Module: MMM-Bambulink

This [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror) module displays the live status of your Bambu Lab 3D printer (print progress, temperatures, AMS filaments) directly on your mirror.

MMM-Bambulink connects to your printer over the local network using Bambu Lab's LAN credentials (MQTT over TLS). Data is pushed by the printer in real time, no cloud request is made by the module.

> **Important: "LAN Only" mode must stay DISABLED on the printer.** The module only needs the printer IP address, LAN Access Code and serial number; the printer can stay connected to Bambu Cloud.

![MMM-Bambulink: H2S and H3C](thumbnails/example.png)

*Left: H2S with one AMS. Right: H3C with 9 toolheads and the AMS dryer. Default MagicMirror² theme, no custom CSS.*

## Requirements

- **MagicMirror² 2.37.0 or later** (check with `grep '"version"' ~/MagicMirror/package.json`). On an older version the module is not loaded and the MagicMirror² logs say so. Stay on `v0.4.2` if you cannot update yet.
- Node.js: the version required by your MagicMirror² (see its release notes).
- **Optional, for the camera** (`camera: true`): `ffmpeg` on the Pi (`sudo apt install ffmpeg`) and a printer with a local live view (X1, H2, H3 series) with **LAN Mode Liveview** turned on in the printer network settings ("LAN Only" mode is not needed).

To use this module, you need the following information:

- The IP address of your Bambu Lab printer
- The printer's LAN Access Code
- The printer serial number

You can find them on the printer screen (network / LAN settings and device information) or in Bambu Studio / Bambu Handy. These three values are required in the configuration to establish the connection with your printer.

## Key Features

- Monitor your Bambu Lab printer directly from MagicMirror².
- Local connection using **MQTT over TLS** on port **8883** (encrypted; the printer certificate is not verified, see [Security](#security)).
- Real-time updates pushed by the printer, plus a periodic full status request (`pushallInterval`).
- Support for **incremental reports** (P1 / A1 series and others): partial MQTT messages are merged into the last known state, so the AMS, layer, job name and temperatures stay displayed between two full reports.
- "Printer offline" message with the time of the last data received when the printer is switched off.
- Custom printer title using the `printerModel` option.
- Two temperature display modes:
  - **tile view** (`tiles`)
  - **graph view** (`graph`)
- Visual **AMS** display, for **every connected AMS** (AMS 1 to 4 and AMS HT):
  - humidity and temperature of each AMS,
  - filament color and loaded filament type for each slot,
  - slots named like in Bambu Studio (A1–A4, B1–B4…, HT1).
- Automatic highlight of the **active AMS slot** during printing, on any AMS, including when the printer switches filament.
- **Printers with several toolheads** (confirmed on an H3C with 9 toolheads and a P3C with up to 7 toolheads): a **Toolheads** panel replaces the AMS panel. Each tile shows the toolhead number, the color, type and remaining amount of its filament, and its temperature. The mounted toolhead is highlighted and shows its target temperature while it heats ("150°/220°"). The top line of the panel shows the AMS temperature and humidity and, for an AMS with a filament dryer zone (H3C), the dryer temperature and humidity on the right ("Dryer (T6-T8)", with the toolheads fed from the dryer), with a small red heat icon in front of "Dryer" while it dries (`--bambu-dryer-active-color`). A thin line then separates the "Toolheads" title and tiles. In this mode the nozzle tile is hidden, the bed and chamber tiles move below the Toolheads panel, and the graph keeps a single nozzle line that follows the mounted toolhead, with the bed and chamber lines. Single-toolhead printers (H2S, P1, X1, A1…) keep the AMS panel exactly as before (`headsDisplay`).
- **Camera and compact view** (`camera`, `view`): live video of the print (X1 / H2 / H3 printers with LAN Mode Liveview), shown only while the printer prints. The compact view keeps the title, the video, the progress, the AMS / dryer line, the toolhead in use, the bed and the chamber: for example on the second page of [MMM-pages](https://github.com/edward-shen/MMM-pages), with the full module on the first page.
- **Several printers**: add one MMM-Bambulink entry per printer in `config.js`. Each printer gets one MQTT connection, shared by every screen that shows the mirror.
- **English, French, German and Portuguese**: the texts follow the `language` of your `config.js` (`en`, `fr`, `de`, `pt`; other languages fall back to English).
- **Credentials stay on the Raspberry Pi**: the module helper reads the IP address, Access Code and serial number from `config.js` on the Pi, never from the browser.
- **Neutral design that follows your mirror's theme**: the module uses the MagicMirror² font and text colors (`--font-primary`, `--color-text`, `--color-text-dimmed`, `--color-text-bright`). Every style can be changed in `config/custom.css` with `--bambu-*` CSS variables (see [Styling with custom.css](#styling-with-customcss)).
- Compact layout: with one AMS the module is about 290 px high at the default sizes.
- Simple installation inside the standard MagicMirror² module structure.

## Development Status

The module is functional and ready to use in a standard MagicMirror² environment.

Version 0.7.0 adds the camera (live video of the print, with `ffmpeg` on the Pi) and a compact view. See [CHANGELOG.md](CHANGELOG.md).

Version 0.6.0 adds support for printers with several toolheads (Bambu Lab H3C): a Toolheads panel with the temperature of every toolhead, and a graph nozzle line that follows the mounted toolhead. Nothing changes for single-toolhead printers. See [CHANGELOG.md](CHANGELOG.md).

Version 0.5.0 is a security and maintenance release: credentials are read on the Pi only, texts are translated (English / French), the display is no longer redrawn when nothing visible changes, and MagicMirror² 2.37.0 or later is required. See [CHANGELOG.md](CHANGELOG.md).

Version 0.4.0 replaces the rounded cards of 0.3.x with a neutral, flat design (transparent panels separated by thin lines, no shadows, no gradients, no bold or upper-case text). If you liked the old look, you can rebuild most of it with the CSS variables below, or stay on `v0.3.2`.

You can support my work here -> <a href="https://buymeacoffee.com/taginside"><img src="thumbnails/bmc_qr.png" alt="Buy me a coffee" width="100"></a>

## Compatibility

MMM-Bambulink is designed for **MagicMirror²** and **Bambu Lab printers** with **"LAN Only" mode disabled** (default printer setting).

Compatibility is confirmed on a Bambu Lab **H2S**, a Bambu Lab **H3C** (9 toolheads) and a Bambu Lab **P3C** (up to 7 toolheads). Feedback for other models (X1, P1, P2S, A1, H2D…) is welcome.

## Installation

Go to your MagicMirror `modules` directory:

```bash
cd ~/MagicMirror/modules
```

Clone the repository:

```bash
git clone https://github.com/TAGinside/MMM-Bambulink
```

Enter the module directory:

```bash
cd MMM-Bambulink
```

Install the Node.js dependencies:

```bash
npm install --omit=dev
```

## Configuration

Add the module to the `modules` array in your `config/config.js` file:

```javascript
  {
    module: "MMM-Bambulink",
    position: "top_left",
    config: {
      ip: "192.168.1.x",                // Printer IP address
      accessCode: "xxxxxxxx",           // LAN Access Code (printer settings)
      serial: "XXXXXXXX",               // Printer serial number
      updateInterval: 5000,             // Connection status check in ms
      offlineTimeout: 60000,            // No data for this long (ms) => "printer offline"
      pushallInterval: 300000,          // Full status request every 5 min (min 60000, 0 = off)

      printerModel: "H2S",              // Displayed printer name or model
      temperatureDisplayMode: "tiles",  // "tiles" or "graph"

      display: {
        graphMinutes: 30                // Time span of the graph
      },

      temperatureColors: {
        nozzle: "#ff4d4f"               // Red (bed and chamber keep their default color)
      }
    }
  },
```

Then check your configuration and restart MagicMirror²:

```bash
cd ~/MagicMirror
node --run config:check
```

After any change to `config.js`, restart MagicMirror²: the module helper reads it when MagicMirror² starts.

### Several printers

Add one entry per printer, each with its own `ip`, `accessCode` and `serial`:

```javascript
  {
    module: "MMM-Bambulink",
    position: "top_left",
    config: { ip: "192.168.1.10", accessCode: "xxxxxxxx", serial: "XXXXXXXX", printerModel: "H2S" }
  },
  {
    module: "MMM-Bambulink",
    position: "top_right",
    config: { ip: "192.168.1.11", accessCode: "yyyyyyyy", serial: "YYYYYYYY", printerModel: "P1S", temperatureDisplayMode: "graph" }
  },
```

Result with this configuration: on the left an H2S with three AMS (AMS 1, AMS 2 and an AMS HT, active slot B2 highlighted), on the right a P1S with one AMS and the temperature graph (demo data, mirror with a custom font in `custom.css`):

![Two printers, several AMS including an AMS HT](thumbnails/demo-multi-printers.png)

### Camera and compact view (MMM-pages)

Two entries for the same printer share one MQTT connection. Here the full module is on page 0 and the compact view with the camera on page 1 of [MMM-pages](https://github.com/edward-shen/MMM-pages) (remove `MMM-Bambulink` from the `fixed` list of MMM-pages):

```javascript
  {
    module: "MMM-Bambulink",
    position: "top_left",
    classes: "page0",
    config: { ip: "192.168.1.10", accessCode: "xxxxxxxx", serial: "XXXXXXXX", printerModel: "H3C" }
  },
  {
    module: "MMM-Bambulink",
    position: "top_left",
    classes: "page1",
    config: { ip: "192.168.1.10", accessCode: "xxxxxxxx", serial: "XXXXXXXX", printerModel: "H3C", view: "compact", camera: true }
  },
```

The helper starts `ffmpeg` only while the printer prints **and** a screen shows the camera; it stops it when the page is hidden. The first image takes about 3 seconds. On a Raspberry Pi 3B+, 15 frames per second at 480 px use about 1.6 of its 4 cores; `cameraFps: 1` uses about 0.3 core (one key frame per second, nearly live).

### Options

| Option | Description | Type | Default |
|---|---|---|---|
| `ip` | **Required.** Printer IP address on your local network. | string | `""` |
| `accessCode` | **Required.** Printer LAN Access Code. | string | `""` |
| `serial` | **Required.** Printer serial number. | string | `""` |
| `printerModel` | Title displayed at the top of the module. `""` hides it (you can then use the standard MagicMirror² `header` option instead). | string | `"Bambu Lab"` |
| `mqttPort` | Printer MQTT port. | number | `8883` |
| `useTLS` | Use MQTT over TLS (required by Bambu printers). The printer certificate is not verified, see [Security](#security). | boolean | `true` |
| `updateInterval` | How often (ms) the display checks the connection status. Printer data itself is pushed in real time. `0` disables the check. | number | `5000` |
| `offlineTimeout` | If no data is received for this long (ms), the printer is shown as offline and the module reconnects. | number | `60000` |
| `pushallInterval` | How often (ms) a full status is requested from the printer ("pushall"). Values below `60000` are raised to `60000` to avoid slowing the printer down. `0` disables it (a full status is still requested at each connection). | number | `300000` |
| `temperatureDisplayMode` | `"tiles"` (nozzle / bed / chamber tiles) or `"graph"` (temperature graph). | string | `"tiles"` |
| `view` | `"full"`: complete module. `"compact"`: title, camera, progress, AMS / dryer line, toolhead in use (color, number and filament, with its current / target temperature; it keeps the last toolhead during a toolhead change, so you can see it cool down), bed and chamber. | string | `"full"` |
| `camera` | Live video of the print, shown only while the printer prints (X1 / H2 / H3 printers with LAN Mode Liveview turned on; needs `ffmpeg` on the Pi). When the print is finished or failed, the last image stays on screen until the next print. See [Security](#security). | boolean | `false` |
| `cameraFps` | Frames per second of the video, `1` to `30`. `1` decodes only the key frames (about 0.3 core on a Pi 3B+); higher values decode the whole stream. | number | `15` |
| `cameraWidth` | Width of the video in px (`160` to `1920`). In the compact view, the module takes this width. | number | `480` |
| `headsDisplay` | Toolheads panel for printers with several toolheads (H3C, P3C…), in place of the AMS panel. `"auto"`: shown when the printer reports more than one toolhead. `"on"`: always shown. `"off"`: never shown (AMS panel, nozzle tile and `nozzle_temper` as before). When the panel is shown, the nozzle tile is hidden and the graph nozzle line follows the mounted toolhead. | string | `"auto"` |
| `display.scale` | Global zoom of the module. | number | `1` |
| `display.width` | Module width in pixels. | number | `320` |
| `display.graphHeight` | Graph height in pixels. | number | `100` |
| `display.graphMinutes` | Time span of the graph in minutes. | number | `30` |
| `display.graphLineWidth` | Graph line width in pixels. | number | `2` |
| `display.graphShowFill` | Fill the area under the graph lines (flat, light color). | boolean | `true` |
| `display.graphShowLegend` | Show the graph legend. | boolean | `true` |
| `display.graphShowGrid` | Show the graph grid. | boolean | `true` |
| `display.graphShowDots` | Show a dot on every measured point of the graph lines. | boolean | `false` |
| `display.borderRadius` | Corner radius in pixels (progress bar, color squares, active slot, panels). `0` = square corners. | number | `0` |
| `display.contentGap` | Space between elements inside a panel (px). `0` is allowed. | number | `8` |
| `display.sectionGap` | Space above and below the line between two panels (px). `0` is allowed. | number | `10` |
| `display.fontSizes.base` | Value font size (px). | number | `16` |
| `display.fontSizes.label` | Label font size (px): "Job", "Couche", slot names, AMS humidity… | number | `13` |
| `display.fontSizes.progress` | Progress percentage font size (px). | number | `32` |
| `display.fontSizes.temperatureValue` | Temperature value font size (px). | number | `16` |
| `display.fontSizes.temperatureTarget` | Target temperature font size (px). | number | `13` |
| `display.fontSizes.graphLabel` | Graph axis labels font size (px). | number | `12` |
| `temperatureColors.nozzle` | Nozzle color (color square and graph line). | string | `"#ff4d4f"` |
| `temperatureColors.bed` | Bed color (color square and graph line). | string | `"#ff9f1a"` |
| `temperatureColors.chamber` | Chamber color (color square and graph line). | string | `"#4da3ff"` |

You only need to set the `display` and `temperatureColors` sub-options you want to change: missing ones use the default values above.

Only the `display` and `temperatureColors` options that you write in `config.js` are applied as inline styles. The other ones stay in the module CSS, so `custom.css` can change them (see below). A value that is missing, not a number or too small (for example `width: 0`) is ignored and the default value is used.

## Styling with custom.css

The module has no colors or font of its own: it uses the MagicMirror² theme. Without any `custom.css`, it looks like the default MagicMirror² modules (Roboto Condensed, gray and white text), as in the screenshot at the top of this page. The two-printer screenshot above shows the same module with another font set in `custom.css`.

Each style uses a `--bambu-*` CSS variable. The module CSS does not declare these variables, it only gives a default value in `var()`. Set them in `~/MagicMirror/config/custom.css`, on the `.MMM-Bambulink` selector.

Priority order: option in `config.js` > `custom.css` > module CSS.

| Variable | Use | Default |
|---|---|---|
| `--bambu-font` | Font family | `var(--font-primary)` |
| `--bambu-text` | Normal text (values) | `var(--color-text)` |
| `--bambu-text-dimmed` | Labels, target temperatures, graph labels | `var(--color-text-dimmed)` |
| `--bambu-text-bright` | Title, progress, temperatures, AMS title | `var(--color-text-bright)` |
| `--bambu-line-color` | Line between panels, border of the filament color squares | `rgba(255, 255, 255, 0.15)` |
| `--bambu-panel-bg` | Panel background | `transparent` |
| `--bambu-panel-padding` | Panel inner space | `0` |
| `--bambu-radius` | Corner radius (= `display.borderRadius`) | `0` |
| `--bambu-gap` | Space inside a panel (= `display.contentGap`) | `8px` |
| `--bambu-section-gap` | Space around the line between panels (= `display.sectionGap`) | `10px` |
| `--bambu-width` | Module width (= `display.width`) | `320px` |
| `--bambu-scale` | Module zoom (= `display.scale`) | `1` |
| `--bambu-font-size` | Values (= `display.fontSizes.base`) | `16px` |
| `--bambu-label-size` | Labels (= `display.fontSizes.label`) | `13px` |
| `--bambu-progress-size` | Progress percentage (= `display.fontSizes.progress`) | `32px` |
| `--bambu-temp-size` | Temperature values (= `display.fontSizes.temperatureValue`) | `16px` |
| `--bambu-temp-target-size` | Target temperatures (= `display.fontSizes.temperatureTarget`) | `13px` |
| `--bambu-graph-label-size` | Graph axis labels (= `display.fontSizes.graphLabel`) | `12px` |
| `--bambu-graph-height` | Graph height (= `display.graphHeight`) | `100px` |
| `--bambu-graph-grid-color` | Graph grid | `rgba(255, 255, 255, 0.08)` |
| `--bambu-progress-color` | Progress bar | `var(--color-text-bright)` |
| `--bambu-progress-track` | Progress bar background | `rgba(255, 255, 255, 0.15)` |
| `--bambu-progress-height` | Progress bar height | `4px` |
| `--bambu-active-color` | Frame of the active AMS slot and of the mounted toolhead | `var(--color-text-bright)` |
| `--bambu-dryer-active-color` | Heat icon in front of "Dryer" while the AMS dryer is drying (H3C) | `#ff4d4f` |
| `--bambu-camera-width` | Module width in the compact view with the camera (`cameraWidth` in `config.js` wins) | `480px` |
| `--bambu-swatch-size` | Size of the color squares | `10px` |
| `--bambu-nozzle-color` | Nozzle color (= `temperatureColors.nozzle`) | `#ff4d4f` |
| `--bambu-bed-color` | Bed color (= `temperatureColors.bed`) | `#ff9f1a` |
| `--bambu-chamber-color` | Chamber color (= `temperatureColors.chamber`) | `#4da3ff` |

The real color of each filament spool is data from the printer: it cannot be changed.

Example `custom.css`:

```css
/* MMM-Bambulink: green progress bar, gray temperature squares,
   and panels with a dark background and rounded corners */
.MMM-Bambulink {
  --bambu-progress-color: #2ee59d;
  --bambu-nozzle-color: #8c8c8c;
  --bambu-bed-color: #8c8c8c;
  --bambu-chamber-color: #8c8c8c;
  --bambu-panel-bg: rgba(255, 255, 255, 0.04);
  --bambu-panel-padding: 10px;
  --bambu-radius: 8px;
}
```

The module CSS classes keep the `bambu-` prefix (for example `.bambu-summary-title`, `.bambu-temp-card`, `.bambu-ams-slot.is-active`) if you need a rule that the variables do not cover.

## How to Use

After adding the module to `config/config.js`, restart MagicMirror².

Once running, the module will display your Bambu Lab printer information in the selected MagicMirror position, such as `top_left`, using the temperature display mode you configured.

When the module is hidden (for example by a presence sensor or page module), it stops redrawing and stops requesting full status updates from the printer (once every screen has hidden it). It catches up as soon as it is shown again. The MQTT connection stays open, so the temperature graph keeps filling.

## Security

- **Credentials stay on the Pi.** The browser only sends the module configuration as written in `config.js`. The helper uses it to find the matching entry in `config.js` on the Pi and connects with the IP address, Access Code and serial number of that entry. A configuration that matches no entry is refused, so a device on your network cannot make the helper send your Access Code to another address.
- **The Access Code is readable on the mirror's network.** It is shown on the `http://<mirror>:8080/config` page to every device allowed by `ipWhitelist`.
- **Keep the mirror local.** Leave `address: "localhost"` if nothing else needs to open the mirror, or limit `ipWhitelist` to your local network. Never expose MagicMirror² directly to the internet, and do not set `cors: "allowAll"` (it lets any allowed device use the mirror as an open web proxy).
- **The printer certificate is not verified.** Bambu printers use a certificate signed by Bambu's own authority, and the module accepts it without checking it. The connection is encrypted, but a device that pretends to be your printer on your local network could receive the Access Code. `useTLS: false` would send it in clear: keep `useTLS: true`.
- **If your Access Code was ever published** (in a screenshot, a forum post or a git repository), generate a new one on the printer.
- **Camera stream.** With `camera: true`, the helper serves the video at `/MMM-Bambulink/camera/<random token>` on the mirror, to the devices allowed by `ipWhitelist` only. The printer address and Access Code stay on the Pi (they are passed to `ffmpeg` and never logged); the video is always read from the `ip` of `config.js`.
- **Error details stay in the logs.** The browser only gets a short status (offline, connecting…); addresses and system errors are written in the MagicMirror² logs on the Pi.

## Update

To update the module:

```bash
cd ~/MagicMirror/modules/MMM-Bambulink
git pull
npm install --omit=dev
```

Then restart MagicMirror². Tada !

Updating from 0.4.x: version 0.5.0 requires MagicMirror² 2.37.0 or later. Your `config.js` keeps working as it is.

## Troubleshooting

- **"Bambu Lab: connecting…" forever / "Bambu Lab: printer offline"** (in French: "connexion en cours…" / "imprimante hors ligne"): check the IP address, Access Code and serial number, make sure the printer is on the same network as the Raspberry Pi, and that "LAN Only" mode is disabled. The MagicMirror² logs give the exact error (wrong Access Code, printer unreachable…).
- **"MMM-Bambulink: printer not found in config.js"**: the helper found no `config.js` entry matching this module. Restart MagicMirror² after editing `config.js`.
- **The module does not appear at all**: check your MagicMirror² version (2.37.0 or later is required); the logs say "requires MagicMirror² >= 2.37.0" otherwise.
- **A `custom.css` rule has no effect**: an option written in `config.js` (`display`, `temperatureColors`) always wins over `custom.css`. Remove the option from `config.js`, or change the value there.
- **The module overlaps another module**: reduce `display.fontSizes`, `display.sectionGap` or `display.graphHeight`, or use `temperatureDisplayMode: "tiles"` (the graph mode is about 85 px higher).
- Logs are printed by the module helper with the prefix `[MMM-Bambulink] [imprimante …XXXX]` (last 4 characters of the serial number) in the MagicMirror² terminal, or with `pm2 logs` if you run MagicMirror² with pm2. They follow the MagicMirror² `logLevel` option.
- Display problems: start MagicMirror² with `node --run start:dev` (from `~/MagicMirror`) and look at the browser console.
- **"Camera: turn on LAN Mode Liveview on the printer"**: the printer does not offer a local video stream. Turn on LAN Mode Liveview in its network settings (X1 / H2 / H3 series). P1 and A1 printers are not supported.
- **"Camera: ffmpeg is not installed on the Pi"**: run `sudo apt install ffmpeg`, then restart MagicMirror².
- **The mirror is slow while the camera is shown**: set `cameraFps: 1`, or a smaller `cameraWidth`.
- To keep the logs small, the helper only logs connection state changes. When the printer is off, the same MQTT error is logged once, not at every reconnection attempt.

## Use Cases

MMM-Bambulink is especially useful in:

- a workshop,
- a technical office,
- a home lab,
- a smart home dashboard centered around MagicMirror².

It allows you to quickly monitor an active print, confirm that the printer is responding, and keep a live visual overview of the current job without constantly opening Bambu Studio.

## About

The module is source-available under the [MIT license with the Commons Clause](LICENSE):

- free to use, modify, fork and share with the community;
- selling the module, or a product or service whose value comes mainly from it, is not allowed;
- copies and forks must keep the copyright notice (TAGinside) and the license text.

Versions up to v0.4.1 were released under the plain MIT license.

Feedback is always welcome, especially for printer compatibility, AMS behavior, and display improvements.
