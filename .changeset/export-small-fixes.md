---
"react-data-export": patch
---

- Hooks no longer leave an abort listener on a long-lived `signal` for every export.
- `exportWorkbook` gives each sheet without a `name` the lowest free `Sheet1`, `Sheet2`, …, compared without regard to letter case with the names you gave. A workbook with two or more unnamed sheets, or with an unnamed sheet next to one you named `Sheet1` in any letter case, was rejected with `DUPLICATE_SHEET_NAME` and now exports; if it has another fault, it is now rejected for that fault.
- `react-data-export/legacy`: a CSV `<ExcelFile>` with no sheets rejects with `NO_SHEETS`, like xlsx, instead of a `TypeError` from the CSV writer.
- `exportDataset`, `exportWorkbook` and `exportTable` reject a `filename` that is neither a string (or a `String` object, used as its text) nor `undefined` or `null` (both keep the default name) with a `TypeError` before the file is built, with a clear message.
