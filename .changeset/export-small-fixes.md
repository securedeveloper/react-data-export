---
"react-data-export": patch
---

- Hooks no longer leave an abort listener on a long-lived `signal` for every export.
- `exportWorkbook` names sheets without a `name` `Sheet1`, `Sheet2`, … in order (skipping names you gave), instead of rejecting because they all defaulted to `Sheet1`.
- `react-data-export/legacy`: a CSV `<ExcelFile>` with no sheets rejects with `NO_SHEETS`, like xlsx, instead of a `TypeError` from the CSV writer.
- A `filename` that is not a string is rejected before the file is built, with a clear message.
