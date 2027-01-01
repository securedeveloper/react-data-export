---
"react-data-export": patch
---

- Hooks no longer leave an abort listener on a long-lived `signal` for every export.
- `exportWorkbook` names sheets without a `name` `Sheet1`, `Sheet2`, … in order (skipping names you gave), instead of rejecting because they all defaulted to `Sheet1`.
