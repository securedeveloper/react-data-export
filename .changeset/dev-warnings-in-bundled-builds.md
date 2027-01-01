---
"react-data-export": patch
---

Development warnings now show in browser development builds made by Vite, webpack 5, Rspack, Parcel and esbuild. Before, the check needed a `process` global, so only Next.js and Node saw them. You may now see, in development, the `react-data-export/legacy` deprecation notice and its sheet-name, CSV and `fileExtension` warnings, and `<ExcelExport>`'s misuse error. Production builds are unchanged, and no exported file changes. Without a bundler (a plain module script) no warnings are shown.
