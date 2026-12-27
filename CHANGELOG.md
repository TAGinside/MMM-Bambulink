# Changelog

All notable changes to MMM-Bambulink are listed here.

## [0.7.2] - 2026-12-27

### Security

- Security update of the dependencies (`package-lock.json`): `mqtt` 5.17.0 → 5.18.1 and `ws` 8.23.1 → 8.23.4. They fix the published advisories [GHSA-2xf5-7hjp-m672](https://github.com/mqttjs/MQTT.js/security/advisories/GHSA-2xf5-7hjp-m672), [GHSA-8x5f-r7g6-h43w](https://github.com/mqttjs/MQTT.js/security/advisories/GHSA-8x5f-r7g6-h43w), [GHSA-pvrg-p9m2-7qv5](https://github.com/mqttjs/MQTT.js/security/advisories/GHSA-pvrg-p9m2-7qv5) (high), [GHSA-6449-rfpg-vr59](https://github.com/mqttjs/MQTT.js/security/advisories/GHSA-6449-rfpg-vr59) (medium) and [GHSA-vqph-33jr-fw49](https://github.com/mqttjs/MQTT.js/security/advisories/GHSA-vqph-33jr-fw49) (low) in `mqtt`, and four high severity denial-of-service advisories in `ws`.
- The exposure of this module was limited: it only connects to your own printer, with MQTT 3.1.1, without a proxy or WebSocket. The update is still recommended. The code of the module does not change.

## [0.7.1] - 2026-12-21

### Changed

- Camera: when the print is finished or failed, the last image stays on screen (served by the helper at `/MMM-Bambulink/camera/<token>/last.jpg`) until the next print. `ffmpeg` stays stopped.
- Compact view, printers with several toolheads (H3C): the toolhead tile shows the color, toolhead number and filament ("T1 · PLA") with its current / target temperature, and keeps the last toolhead during a toolhead change (it showed "Nozzle" before), so you can see it cool down after the print.
- The "Nozzle" label is now "Toolhead" (tile, compact view and graph legend).

### Added

- German (`de`) and Portuguese (`pt`, Portugal) translations.

## [0.7.0] - 2026-12-21

### Added

- Camera: live video of the print (`camera: true`), only while the printer prints and only while a screen shows it. The helper reads the local RTSPS stream of the printer (X1 / H2 / H3 series with LAN Mode Liveview turned on) with `ffmpeg` and serves it as MJPEG on the mirror, at a random address. New options `cameraFps` (default `15`; `1` = key frames only, very light) and `cameraWidth` (default `480`).
- Compact view (`view: "compact"`): title, camera, progress, AMS / dryer line, toolhead in use (or nozzle), bed and chamber. For example on the second page of MMM-pages, with the full module on the first page.
- Several `config.js` entries for the same printer (same IP, port and serial number) now share one MQTT connection.

### Changed

- Toolheads panel (H3C): while the AMS dryer dries, a small red heat icon shows in front of "Dryer"; the text keeps its normal color (`--bambu-dryer-active-color` now colors the icon).
- Toolheads panel (H3C): the "·D" marks on the dryer toolheads are removed ("Dryer (T6-T8)" already names them).

## [0.6.3] - 2026-12-21

### Changed

- Toolheads panel (H3C): the dryer label lists the toolheads fed from the dryer, for example "Dryer (T6-T8)".

## [0.6.2] - 2026-12-21

### Changed

- Toolheads panel (H3C): new header. One line shows "AMS" temperature and humidity on the left and "Dryer" temperature and humidity on the right; the dryer part turns red while it dries (new CSS variable `--bambu-dryer-active-color`, default `#ff4d4f`). A thin line then separates the "Toolheads" title and the tiles. The dryer no longer shows the drying target and remaining time, and the toolhead list after "Dryer" is removed (the "·D" marks on the tiles stay).

## [0.6.1] - 2026-12-21

### Fixed

- Printers with several toolheads (H3C): a toolhead could be shown twice (10 tiles instead of 9) after a toolhead change. The mounted toolhead takes id 0 in `device.nozzle.info`, so the helper kept the old entry of that toolhead. Array items that have an `addr_id` are now merged by their position (`addr_id`) instead of their `id`. Other arrays (AMS, trays…) are merged by `id` as before.

## [0.6.0] - 2026-12-21

### Added

- Support for printers with several toolheads (tested on a Bambu Lab H3C with 9 toolheads). The helper reads every toolhead from `device.nozzle.info`: position, temperature, and the filament of its AMS slot.
- **Toolheads** panel, in place of the AMS panel: one tile per toolhead with its number, the color, type and remaining amount of its filament, and its temperature. The mounted toolhead is highlighted like the active AMS slot and shows its target temperature while it heats (3° or more from the target). The panel title shows "AMS" with its humidity and temperature, and the bed and chamber tiles move below the panel.
- New option `headsDisplay`: `"auto"` (default, panel shown when the printer reports more than one toolhead), `"on"` or `"off"`.
- AMS with drying zones (H3C): humidity and temperature are read from each zone (`zone_info`) when the AMS gives no global value.
- Filament dryer zone (H3C, `zone_dry_info: "1"`): in the Toolheads panel, the title shows the normal zone only, and a second line shows the dryer zone ("Dryer (T6, T8)", humidity and temperature). While it dries, the line shows the drying temperature and the remaining time (`dry_setting.dry_temperature`, `dry_time`). The toolheads fed from the dryer are marked with "·D" ("T6·D").

### Fixed

- On a printer with several toolheads, the nozzle tile and the graph showed `nozzle_temper`, which does not always follow the mounted toolhead. With the Toolheads panel, the nozzle tile is hidden (each toolhead tile shows its temperature; bed and chamber tiles stay) and the graph keeps one nozzle line that follows the mounted toolhead, instead of one line per toolhead. Single-toolhead printers keep the nozzle tile and `nozzle_temper`.
- README: missing line break in the feature list.

## [0.5.0] - 2026-12-06

### Security

- The module helper now reads the printer IP address, Access Code and serial number from `config.js` on the Raspberry Pi. The browser only sends the module configuration as written in `config.js`, which the helper uses to find the matching entry; a configuration that matches no entry is refused. A device on the local network can no longer make the helper connect to another address with your Access Code.
- One MQTT connection per printer, shared by every screen: opening the mirror on another screen no longer restarts the connection, and a client can no longer open connections in a loop.
- The browser only receives a short status code (`UNREACHABLE`, `AUTH_FAILED`…) instead of the raw error text (addresses, ports, system messages). The details stay in the MagicMirror² logs.
- README: new "Security" section, and the configuration example keeps the Access Code in `config/config.env` (`${SECRET_…}`).

### Changed

- **MagicMirror² 2.37.0 or later is required** (`requiresVersion`, in the module and its helper).
- Texts are translated: English and French, following the `language` of `config.js` (English for other languages).
- The display is only redrawn when a displayed value changes or when the graph gets a new point, and never while the module is hidden.
- Connection state changes are drawn without the 300 ms fade (a fade could put back an old "connecting…" screen).
- The helper logs through the MagicMirror² logger (`Log`), so errors show as errors and follow `logLevel`.
- The module code is wrapped in a function: its constants are no longer global and cannot clash with another module.
- `package.json`: lowercase package name, `"type": "commonjs"`, keywords fixed. `package-lock.json` is now versioned (mqtt 5.17.0).

## Earlier versions

See the git tags and commit history (v0.4.2 and before).
