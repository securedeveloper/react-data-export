// Shared by the CSV formula guard tests (export, table and legacy paths).

/** Text values javascript-excel's guard prefixes with `'` (first character `=`, `+`, `-`, `@`, tab, CR). */
export const FORMULA_LIKE: string[] = ['=1+1', '+1', '-1', '@x', '\t1', '\r1'];

/** The fields of a CSV text (comma, CRLF records, `"` quoting), without a BOM. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push(field), (field = '');
    else if (ch === '\r' && text[i + 1] === '\n') row.push(field), rows.push(row), (row = []), (field = ''), i++;
    else field += ch;
  }
  if (field !== '' || row.length) row.push(field), rows.push(row);
  return rows;
}
