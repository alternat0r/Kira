# Kira

A free, offline and private spreadsheet that runs in your browser. It opens and saves Excel (`.xlsx`) and CSV files. "Kira" means "count" in Malay.

**Use it: <https://alternat0r.github.io/Kira/>**

![Kira editor](docs/img/editor.png)

## Features

- Spreadsheet grid with about 180 worksheet functions, cross-sheet references and named ranges
- Cell formatting, number formats (including Ringgit), merge, freeze panes, format painter
- Multiple open documents and multiple worksheets
- A4 pages: 100% view by default, fit to screen width, page breaks, thumbnails of every page, print / save as PDF
- Tables with preset styles, pictures with cropping, charts
- Sort, filter, find and replace, conditional formatting, data validation, comments, pivot summaries
- Excel and CSV import / export, drag and drop, a warning for files over 50 MB
- The 20 most recent documents and version history, stored only in your browser
- Dark mode, installable, works offline

The full guide, with screenshots, is at [docs.html](https://alternat0r.github.io/Kira/docs.html) and under **About → Documentation** in the app.

## Not supported

Macros / VBA, live PivotTables, dynamic array formulas, external links, `.xls` and password-protected files. Re-saving a workbook drops content Kira does not understand (shapes, sparklines, page headers and footers), so keep the original.

## Privacy

There is no server, account or tracking. Files are processed in your browser and are never uploaded. A Content Security Policy limits the app to its own origin.

## Development

Plain HTML, CSS and JavaScript modules: no dependencies and no build step.

```sh
python -m http.server 8000          # then open http://localhost:8000
npm test                            # unit tests (Node 22+)
python tools/screenshots.py         # refresh documentation screenshots (needs Playwright + Chrome)
python tools/build-sw.py            # refresh the offline file list after adding files
```

| Folder | Contents |
| --- | --- |
| `js/core` | workbook model, formula engine, number formats, pagination |
| `js/grid` | canvas renderer and interactive grid |
| `js/features` | one module per feature, registered in `js/main.js` |
| `js/io` | ZIP, XML, XLSX and CSV |

GitHub Pages serves the `main` branch as it is.

## Versioning

Semantic versioning; see [CHANGELOG.md](CHANGELOG.md). The version is set in `js/version.js`.

## License

[Apache License 2.0](LICENSE)
