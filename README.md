# Sort with Folders

**English** | [한국어](README.ko.md)

<a href="https://www.buymeacoffee.com/lungo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="41" width="174"></a>

Include folders when sorting the File Explorer by created time or modified time. Works on both desktop and mobile (macOS, Windows, Linux, iOS, and Android).

👉 **[Install from Obsidian Community Plugins](https://community.obsidian.md/plugins/sort-with-folders)**

By default, Obsidian's File Explorer always pins folders at the top and sorts them alphabetically (A to Z), even when you sort by **Modified time** or **Created time**. **Sort with Folders** extends the native File Explorer sorting so folders are sorted by date alongside your files (or sorted by date within the top folder group).

## Features

- **Native sort order integration**: Automatically works with Obsidian's built-in File Explorer sort menu:
  - Modified time (new to old / old to new)
  - Created time (new to old / old to new)
  - Optional: File name (Z to A) reverse folder sorting
- **Flexible folder placement**:
  - **Mix folders and files by date** (default): Folders and files are interleaved in a single chronological list.
  - **Keep folders above files**: Folders stay grouped above files, sorted by date among themselves.
- **Folder-specific sort**: Give any folder its own sort order (file name, modified time, or created time, in either direction) from the folder's right-click menu or **Settings → Sort with Folders**. The override applies to that folder and its subfolders, and the nearest rule wins.
- **Consistent folder timestamp calculation**:
  - **Descendant files (default)**: Computes a folder's modified date from the latest `mtime` among all descendant files and its created date from the oldest (or newest) `ctime` among descendant files. Empty folders automatically fall back to OS filesystem metadata via `vault.adapter.stat()`.
  - **Hybrid**: Uses descendant files for modified date (so editing nested notes bubbles the folder up) and OS filesystem metadata for created date (with recursive fallback when unavailable).
  - **OS filesystem metadata**: Uses `vault.adapter.stat()` first and falls back to descendant files when a platform or sync tool reports `0` or unavailable timestamps.
- **Fast and non-blocking**: Recursive timestamps are memoized in memory per sort pass, while filesystem `adapter.stat()` calls are cached with bounded concurrency and debounced refreshes.
- **Desktop & mobile compatible**: Uses only Obsidian APIs with zero Node.js or Electron dependencies.
- **Command palette actions**:
  - `Toggle sorting`
  - `Toggle mixing folders with files`
  - `Refresh cached folder timestamps`

## Privacy & disclosures

- **100% local**: This plugin makes no network requests, requires no external account or payment, contains no ads, accesses no files outside the vault, and collects no telemetry.

## Installation

### From Obsidian Community Plugins (Recommended)

1. Open **Settings → Community plugins** in Obsidian and click **Browse**.
2. Search for **Sort with Folders** (or open [the plugin directory page](https://community.obsidian.md/plugins/sort-with-folders)).
3. Click **Install**, then **Enable**.

### Via BRAT

1. Install and enable the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin in Obsidian.
2. Open BRAT settings → **Add Beta plugin**.
3. Enter `sjeon87/obsidian-sort-with-folders` and click **Add Plugin**.
4. Enable **Sort with Folders** in **Settings → Community plugins**.

### Manual installation

1. Download `main.js` and `manifest.json` from the latest GitHub Release.
2. Copy both files into `<YOUR_VAULT>/.obsidian/plugins/sort-with-folders/`.
3. Reload Obsidian and enable **Sort with Folders** in **Settings → Community plugins**.

## Development & build

```bash
npm install
npm run lint
npm run build
npm test
```

## License

[MIT](LICENSE)
