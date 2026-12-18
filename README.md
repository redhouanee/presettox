<p align="center">
  <img src="build/icon.png" width="96" alt="Presettox icon" />
</p>

<h1 align="center">Presettox</h1>

<p align="center">
  Apply <b>Lightroom mobile presets</b> (<code>.dng</code>, <code>.xmp</code>, <code>.lrtemplate</code>) to your photos on Windows,<br/>
  in a dark Lightroom-style editor with a live before / after preview.
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp; English / Français
  &nbsp;·&nbsp; No admin rights needed
</p>

>  **Not an Adobe product.** Presettox is independent software. It is not made, affiliated with or endorsed by Adobe. Adobe and Lightroom are trademarks of Adobe Inc., used here only to say which preset files Presettox can open.

<p align="center">
  <img src="docs/screenshots/before-after-split.png" alt="Presettox: before / after split view with the Warm Film preset" />
</p>

## Features

- **Opens Lightroom mobile presets directly.** Reads the settings inside `.dng` presets (the files Lightroom mobile shares), `.xmp` presets and old `.lrtemplate` files. You can import single files or a whole folder (sub-folders become groups).
- **Shows each DNG preset's own photo.** The preset list uses the picture saved inside the DNG as the thumbnail, so you see the look the creator made.
- **Live preview.** Hover a preset to preview it on your photo, then click to apply it. You can compare with a split view (drag the divider), side by side, or by holding **Before**.
- **Amount from 0 to 200 %.** Makes a preset weaker or stronger. The sliders show the preset's values, and you can fine-tune them.
- **Fast GPU rendering** (WebGL2) on photos of any size, with a live histogram.
- **Batch.** **Sync to all** copies the preset and edits to every photo, then you export them in one go as JPEG, PNG or WEBP, at full size or resized.
- **Phone DNG photos.** Opens the full-size JPEG preview stored inside the raw file.
- **Windows integration.** Installer in English and French, "Open with Presettox" in Explorer, and sample presets.

<p align="center">
  <img src="docs/screenshots/side-by-side.png" width="49%" alt="Side by side comparison with the Moody Teal preset" />
  <img src="docs/screenshots/export.png" width="49%" alt="Export dialog" />
</p>

## Install

1. Download **`Presettox-Setup-x.y.z.exe`** from [Releases](../../releases/latest) and run it.
   - Or download **`Presettox-x.y.z-portable.exe`** if you don't want to install anything.
2. Windows SmartScreen may warn you, because the app is not code-signed yet. Click **More info → Run anyway**.

## How to use it

1. **Import presets** with **Presets** in the top bar, or drag files onto the left panel.
2. **Import photos** (JPG, PNG, WEBP or phone DNG) with **Photos**, or drag them into the middle.
3. **Hover** a preset to preview it, and **click** it to apply it.
4. Adjust **Amount** and the sliders. Double-click a slider to reset it to the preset's value.
5. **Export** the current photo or all of them.

| Key | Action |
|---|---|
| `\` | Show / hide the original |
| `Y` | Before / After split |
| `Shift+Y` | Before / After side by side |
| `↑` / `↓` | Previous / next preset |
| `←` / `→` | Previous / next photo |
| `Ctrl+O` / `Ctrl+P` / `Ctrl+E` | Import photos / import presets / export |

## Supported settings

Exposure, Contrast, Highlights, Shadows, Whites, Blacks, white balance (incremental and Kelvin), Vibrance, Saturation, Texture, Clarity, Dehaze, the HSL mixer, B&W with the gray mixer, color grading and split toning, parametric, point and RGB tone curves, post-crop vignette, grain and sharpening.

Presettox uses its own GPU approximation of Lightroom's processing, so results are close to Adobe's but not pixel-identical. These are not supported: camera profiles, lens corrections, calibration, local masks, crop and HEIC photos.

## Privacy and security

- **Works offline.** Presettox makes no network requests: no telemetry, no account and no updates check. Your photos never leave your computer.
- **Locked-down Electron.** The window runs sandboxed, with context isolation, no Node.js in the page and a strict Content-Security-Policy. It can't navigate to websites or open other windows, and permission requests (camera, location…) are refused.
- **Limited file access.** The page can only read files you pick or drop, and it can only write exports into a folder you chose in a folder dialog. Export names are cleaned up, never overwrite an existing file, and must be `.jpg`, `.png` or `.webp`.
- Your preset library is stored locally in `%APPDATA%\Presettox`. When you uninstall, you're asked whether to keep or delete it.

## Build from source

You need [Node.js 20+](https://nodejs.org) and, for the installer, [Inno Setup 6.7+](https://jrsoftware.org/isinfo.php) with `ISCC.exe` on the PATH.

```powershell
npm install
npm start            # run the app
npm run dist         # portable exe in dist/
npm run setup        # installer: dist/Presettox-Setup-1.0.0.exe
npm run assets       # redraw the installer wizard images
node samples/make-samples.js   # regenerate the sample presets
```

| Folder | Contents |
|---|---|
| `main.js`, `preload.js` | Electron main process and the small, safe bridge to the page |
| `src/preset.js` | Reads DNG / XMP / lrtemplate presets |
| `src/engine.js` | WebGL2 develop pipeline (tone, color, HSL, curves, effects) |
| `src/app.js`, `src/index.html`, `src/styles.css` | The interface |
| `installer/` | Inno Setup script and wizard artwork |
| `build/` | App icon and the asset generator |
| `samples/` | Three sample presets |

To change the version, edit `version` in `package.json` and `AppVersion` in `installer/presettox.iss`.

---

© Presettox. All rights reserved.

Photos in the screenshots are from [Unsplash](https://unsplash.com) and used under the [Unsplash License](https://unsplash.com/license).

Presettox is not affiliated with, sponsored or endorsed by Adobe Inc. Adobe and Lightroom are registered trademarks or trademarks of Adobe Inc. in the United States and/or other countries. All other trademarks belong to their owners.
