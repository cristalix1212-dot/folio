# Folio

A calm, local-first PDF workspace for Windows. Combine, clean up, fill in, compress, and redact PDFs without uploading anything.

**The interface is fully localized in English and Russian**, and it includes both a light and a dark theme.

![Folio — document view](docs/screenshot-light.png)

| Dark theme | English UI |
| --- | --- |
| ![Folio dark theme](docs/screenshot-dark.png) | ![Folio in English](docs/screenshot-en.png) |

## What it does

- **Merge and reorder.** Drop several PDFs into the window, drag page thumbnails to change the order, rotate scanned pages, delete pages, and save.
- **Real redaction.** Draw a black area over text and press **Erase**. Folio renders that page to a bitmap with the area burned in, replaces the page with the bitmap, and removes the original text layer. The hidden text cannot be selected or copied from the saved file.
- **Text and checkmarks.** Click anywhere on a page, type a date or a name, place a checkmark. Pick the font and exact size; text automatically snaps to the nearest form line (the toggle can be turned off). Notes can be deleted with the hover button, right-click or `Delete`.
- **Start from a blank page.** Create a new empty PDF or insert blank A4 pages into an existing document, without needing a source file.
- **Compression that shows the truth.** Choose image quality and resolution; Folio builds the actual compressed file and shows its real size in megabytes before you save it. If it cannot make the file smaller, the result stays unchanged.
- **Extract and split.** Save a page range as a separate PDF, or split every page into its own file.
- **Close on your terms.** When there are unsaved changes, choose *Save and close*, *Close without saving*, or *Stay*.
- **RU / EN + light / dark.** Clean system fonts, two ordinary themes, no startup ads, no account, no telemetry.
- **Made for modest machines.** The PDF operations live in a Rust core; the interface is plain TypeScript with no UI framework, with lazy thumbnails, capped render resolution, and release builds optimized for size.
- **No start screen with ads.** Opening the app shows an empty drop area, or the document itself when Folio is launched with a file.

## Интерфейс на русском

Приложение полностью переведено на русский язык — язык переключается кнопкой **RU / EN** в заголовке окна. Русская версия доступна наравне с английской:

- все меню, подсказки, диалоги и сообщения на русском;
- русская тема поддерживается в светлом и тёмном оформлении;
- установщик ставит русский и английский языки интерфейса;
- горячие клавиши одинаковы в обеих локалях.

## Download

Grab the installer or the portable build from the [latest release](../../releases/latest):

- `Folio_1.0.0_x64-setup.exe` — installer (current user, no admin rights required);
- `Folio-1.0.0-portable.zip` — unzip anywhere and run `Folio.exe` next to `WebView2Loader.dll`.

Requires Windows 10/11 x64 with the WebView2 runtime (preinstalled on current Windows builds).

> The binaries are not code-signed yet, so SmartScreen may warn on first launch.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+S` | Save in place (or choose a file the first time) |
| `Ctrl+Shift+S` | Save as |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `Delete` | Delete the selected note, otherwise the current page |
| `Ctrl+O` | Open more files |
| `Ctrl+N` | New blank PDF |
| `V` / `T` / `C` / `R` | Select / text / checkmark / redact |
| `Shift+R` | Rotate the current page |
| `+` / `−` / `0` | Zoom in / out / fit |
| `PgUp` / `PgDn` | Previous / next page |
| `Esc` | Leave the tool or close a dialog |

## Privacy

Everything runs on the device. Files are opened by the Rust process, edited locally, and written only where you choose. There are no network requests for documents.

## Build

Requirements:

- Windows 10/11 with the WebView2 runtime (preinstalled on current Windows builds)
- Node.js 20+
- Rust 1.77+ with the MSVC target (recommended) and the Visual Studio C++ build tools

```powershell
npm install
npm run tauri build
```

The executable and NSIS installer appear in `src-tauri/target/release/bundle/`.

For development:

```powershell
npm run tauri dev
```

### Building with the GNU toolchain

The app also builds with `x86_64-pc-windows-gnu` if MinGW-w64 is on `PATH`. Keep the project and the toolchain on an ASCII-only path: the MinGW linker cannot resolve paths containing non-Latin characters. Add this to `.cargo/config.toml`:

```toml
[target.x86_64-pc-windows-gnu]
rustflags = ["-C", "link-arg=-Wl,--exclude-all-symbols"]
```

## Project layout

```
src/                 TypeScript UI, PDF.js rendering, localization
src-tauri/           Rust core: page assembly, overlays, raster redaction, compression
  src/pdf_engine.rs  PDF operations (lopdf + image)
  src/lib.rs         Tauri commands and preview cache
```

## Notes and limits

- Password-protected PDFs are detected and reported; password entry is not implemented yet.
- Editing the layout of existing text is deliberately out of scope. Folio changes pages, not typography.
- Redaction flattens the whole page to an image at approximately 160 DPI, so the page becomes non-selectable. This is what makes the removal irreversible.
- Digital signatures are invalidated by any edit, as with any PDF editor.
- Building and launching Folio from the Windows `Documents` folder may fail with a `BEX64` crash; use the installer or run the portable build from another folder.

## License

MIT.
