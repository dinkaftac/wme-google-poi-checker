# WME Google POI Checker

A userscript for the Waze Map Editor (WME) that lists Waze places whose linked Google place is **permanently closed**, **temporarily closed** or **gone** (broken link).

It only reports problems. It does not change or save any place.

## Features

| Group | Meaning | CSV status |
|---|---|---|
| 🔴 Red (Closed) | Google marks the place as permanently closed | `CLOSED_PERMANENTLY` |
| 🟡 Yellow (Temp Closed) | Google marks the place as temporarily closed | `CLOSED_TEMPORARILY` |
| 🟣 Purple (Broken Link) | The linked Google place is not found or invalid | `NOT_FOUND` |

- Click a place in a list to move the map to it (zoom 18 or closer) and select it.
- Optional highlighting of closed and broken links on the map.
- Copy the results as CSV, or download them as a file.

## Installation

1. Install a userscript manager, such as [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/). Some browsers also need user scripts to be allowed for the extension.
2. **[Install WME Google POI Checker](https://raw.githubusercontent.com/dinkaftac/wme-google-poi-checker/main/wme-google-poi-checker.user.js)**
3. Confirm the installation, then reload WME.

The script runs on the Waze Map Editor at `www.waze.com` and `beta.waze.com`.

## Usage

1. Open WME and select the **Google POI** tab in the sidebar.
2. Move the map to the area you want to check and wait for it to load.
3. Press **Scan Venues**. The script waits up to about 20 seconds for Google's answers.
4. Click a result to review that place.

The status line shows how many places are loaded, how many Google links they have, and how many links are not checked yet. If some are not checked, wait a few seconds and scan again.

### Options

| Option | What it does |
|---|---|
| Highlight closed / broken Google links on the map | Asks Google about every place in view. This is slow, so leave it off while editing roads. Your choice is remembered. |
| Show temporarily closed places | Shows or hides the yellow group. When hidden, these places are also left out of the CSV. |
| Update the lists when the map moves | Refreshes the lists from answers already received. Press **Scan Venues** to check new places. Off after each reload. |

## CSV export

**Copy to CSV** copies the results to the clipboard. **Download CSV** saves them as `google-poi-checker-YYYYMMDD-HHMM.csv`.

Columns: `waze_id`, `waze_name`, `google_id`, `status`, `lon`, `lat`

## Limitations

- Only places currently loaded in WME are listed.
- Each list shows up to 500 places. The CSV includes all results.
- Check each result before editing the map, as Google's information can be wrong or out of date.
- Scanning relies on how the Google Link Enhancer library currently behaves. A library change could stop it working.

## Troubleshooting

| Problem | What to try |
|---|---|
| No **Google POI** tab | Check that the script is enabled, reload WME, and look in the browser console for `[Google POI Checker]` messages. |
| "No Google answers yet" | Google Maps may still be loading. Wait a few seconds and scan again. |
| Library or Turf.js did not load | Check that your network or ad blocker allows `update.greasyfork.org` and `unpkg.com`. |
| Update shows Error 404 | Check that the file in this repository is named `wme-google-poi-checker.user.js` on the `main` branch. |

## Dependencies

- [WME Utils - SDK Google Link Enhancer](https://greasyfork.org/scripts/569692)
- [Turf.js](https://turfjs.org/) version 7

## Support

Report bugs and suggestions in the [issue tracker](https://github.com/dinkaftac/wme-google-poi-checker/issues).

## Author

**dinkaftac** ([GitHub](https://github.com/dinkaftac))
