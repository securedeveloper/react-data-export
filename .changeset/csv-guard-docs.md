---
"react-data-export": patch
---

Docs: the API reference now says exactly what the CSV formula guard covers. A text field whose first character is `=`, `+`, `-`, `@`, tab or carriage return is written with a leading `'`; other text is written as it is. For untrusted text that will be opened in a spreadsheet app, check it before export or export `.xlsx`. No code changes; new tests check that every CSV export path keeps the guard on by default.
