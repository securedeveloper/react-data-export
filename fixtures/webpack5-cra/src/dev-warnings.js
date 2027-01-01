// Development diagnostics page (build-dev-warnings.js builds it with webpack in development
// mode; scripts/bundlers.mjs runs it in jsdom, where there is no `process`).
import { createRoot } from "react-dom/client";
import { ExcelExport } from "react-data-export";
import { ExcelColumn, ExcelFile, ExcelSheet } from "react-data-export/legacy";

createRoot(document.getElementById("root")).render(
  <>
    {/* Neither dataset nor workbook: the misuse error in development. */}
    <ExcelExport />
    {/* Two sheets in a CSV, exported on mount: the one-sheet warning in development. */}
    <ExcelFile filename="two-sheets" fileExtension="csv" hideElement>
      <ExcelSheet name="A" data={[{ a: 1 }]}>
        <ExcelColumn label="A" value="a" />
      </ExcelSheet>
      <ExcelSheet name="B" data={[{ a: 2 }]}>
        <ExcelColumn label="A" value="a" />
      </ExcelSheet>
    </ExcelFile>
  </>,
);
