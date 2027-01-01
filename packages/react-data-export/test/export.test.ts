// exportDataset / exportWorkbook against the real javascript-excel builders
// and writer; only the browser download is mocked. Files are read back with
// javascript-excel/read.
import { isExcelError, type ExcelWarning, type Progress } from 'javascript-excel';
import { download } from 'javascript-excel/dom';
import { read } from 'javascript-excel/read';
import { runInNewContext } from 'node:vm';
import { exportDataset, exportWorkbook, resolveFilename } from '../src/export';
import { FORMULA_LIKE, csvRows } from './csv-guard';

vi.mock('javascript-excel/dom', () => ({ download: vi.fn() }));
const downloadMock = vi.mocked(download);

beforeEach(() => downloadMock.mockClear());

const people = {
  columns: [
    { title: 'Name', key: 'name' },
    { title: 'Age', key: 'age', type: 'number' as const },
  ],
  data: [
    { name: 'Ada', age: 36 },
    { name: 'Alan', age: 41 },
  ],
};

async function values(blob: unknown, sheet = 0): Promise<unknown[][]> {
  const { workbook } = await read(blob as Blob);
  // rows is sparse (a hole is an empty row); Array.from turns holes into [].
  return Array.from(workbook.sheets[sheet]?.rows ?? [], (r) => Array.from(r ?? [], (c) => c?.value));
}

describe('exportDataset', () => {
  it('builds an xlsx with fromDataset, downloads it, and resolves with the result', async () => {
    const result = await exportDataset(people);
    expect(result.filename).toBe('export.xlsx');
    expect(result.format).toBe('xlsx');
    expect(result.warnings).toEqual([]);
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(downloadMock).toHaveBeenCalledWith(result.blob, 'export.xlsx');
    expect(await values(result.blob)).toEqual([
      ['Name', 'Age'],
      ['Ada', 36],
      ['Alan', 41],
    ]);
  });

  it('passes DatasetOptions through to fromDataset (sheet name)', async () => {
    const { blob } = await exportDataset(people, { name: 'People', download: false });
    const { workbook } = await read(blob as Blob);
    expect(workbook.sheets[0]?.name).toBe('People');
  });

  it('download: false builds the file without downloading', async () => {
    const result = await exportDataset(people, { download: false });
    expect(downloadMock).not.toHaveBeenCalled();
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('csv: toCsvBlob, .csv name, BOM by default', async () => {
    const result = await exportDataset(people, { format: 'csv', filename: 'people' });
    expect(result.filename).toBe('people.csv');
    expect(downloadMock).toHaveBeenCalledWith(result.blob, 'people.csv');
    const bytes = new Uint8Array(await (result.blob as Blob).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe('Name,Age\r\nAda,36\r\nAlan,41\r\n');
  });

  it('csv options are passed to toCsvBlob', async () => {
    const result = await exportDataset(people, { format: 'csv', download: false, csv: { delimiter: ';', bom: false } });
    expect(await (result.blob as Blob).text()).toBe('Name;Age\r\nAda;36\r\nAlan;41\r\n');
  });

  it('collects warnings and still calls onWarning', async () => {
    const seen: ExcelWarning[] = [];
    const result = await exportDataset(
      { columns: [{ title: 'N', key: 'n', type: 'number' }], data: [{ n: 'abc' }] },
      { download: false, onWarning: (w) => seen.push(w) },
    );
    expect(result.warnings.map((w) => w.code)).toEqual(['COERCION_FAILED']);
    expect(seen).toEqual(result.warnings);
  });

  it('reports progress from the writer', async () => {
    const ratios: number[] = [];
    await exportDataset(people, { download: false, onProgress: (p: Progress) => ratios.push(p.ratio) });
    expect(ratios.length).toBeGreaterThan(0);
    expect(ratios[ratios.length - 1]).toBe(1);
  });

  it('writes document properties', async () => {
    const { blob } = await exportDataset(people, { download: false, properties: { title: 'Staff' } });
    const { workbook } = await read(blob as Blob);
    expect(workbook.properties?.title).toBe('Staff');
  });

  it('rejects with javascript-excel errors unchanged (invalid sheet name)', async () => {
    const err = await exportDataset(people, { name: 'a/b' }).catch((e: unknown) => e);
    expect(isExcelError(err)).toBe(true);
    expect((err as { code: string }).code).toBe('INVALID_SHEET_NAME');
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it('rejects an unknown format with a TypeError', async () => {
    await expect(exportDataset(people, { format: 'xls' as never })).rejects.toThrow(TypeError);
  });
});

describe('abort', () => {
  it('an already aborted signal rejects before building', async () => {
    const value = vi.fn((r: { name: string }) => r.name);
    const controller = new AbortController();
    controller.abort();
    const err = await exportDataset({ columns: [{ title: 'N', value }], data: [{ name: 'x' }] }, { signal: controller.signal }).catch((e: unknown) => e);
    expect((err as Error).name).toBe('AbortError');
    expect(value).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it('aborting while the file is written rejects with the reason and does not download', async () => {
    const controller = new AbortController();
    const pending = exportDataset(people, { signal: controller.signal });
    controller.abort(new Error('stop'));
    await expect(pending).rejects.toThrow('stop');
    expect(downloadMock).not.toHaveBeenCalled();
  });
});

describe('exportWorkbook', () => {
  it('skips falsy sheets and honours activeSheet among the remaining ones', async () => {
    const showSecret = false;
    const { blob } = await exportWorkbook(
      {
        sheets: [{ ...people, name: 'People' }, showSecret && { ...people, name: 'Secret' }, null, { ...people, name: 'Copy' }],
        activeSheet: 1,
      },
      { download: false },
    );
    const { workbook } = await read(blob as Blob);
    expect(workbook.sheets.map((s) => s.name)).toEqual(['People', 'Copy']);
    expect(workbook.activeSheet).toBe(1);
  });

  it('a sheet with blocks is built with fromDatasets (gap rows between blocks)', async () => {
    const { blob } = await exportWorkbook(
      { sheets: [{ name: 'Both', blocks: [people, { columns: [{ title: 'Total' }], data: [[77]] }], gap: 1 }] },
      { download: false },
    );
    expect(await values(blob)).toEqual([['Name', 'Age'], ['Ada', 36], ['Alan', 41], [], ['Total'], [77]]);
  });

  it('collects warnings from every sheet', async () => {
    const bad = { columns: [{ title: 'N', key: 'n', type: 'number' as const }], data: [{ n: 'x' }] };
    const result = await exportWorkbook({ sheets: [{ ...bad, name: 'A' }, { ...bad, name: 'B' }] }, { download: false });
    expect(result.warnings).toHaveLength(2);
  });

  it('csv with more than one sheet rejects with a TypeError before building', async () => {
    const value = vi.fn(() => 1);
    const sheet = { columns: [{ title: 'N', value }], data: [{}] };
    const err = await exportWorkbook({ sheets: [sheet, sheet] }, { format: 'csv' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect((err as Error).message).toMatch(/one sheet; this workbook has 2/);
    expect(value).not.toHaveBeenCalled();
  });

  it('csv with exactly one remaining sheet works', async () => {
    const result = await exportWorkbook({ sheets: [null, people] }, { format: 'csv', download: false, csv: { bom: false } });
    expect(await (result.blob as Blob).text()).toBe('Name,Age\r\nAda,36\r\nAlan,41\r\n');
  });
});

// RDE-9 item 2: sheets without a name get the lowest free Sheet<n>, in order.
describe('exportWorkbook: sheets without a name', () => {
  const unnamed = people;
  async function names(sheets: Parameters<typeof exportWorkbook>[0]['sheets']): Promise<string[]> {
    const { blob } = await exportWorkbook({ sheets }, { download: false });
    const { workbook } = await read(blob as Blob);
    return workbook.sheets.map((s) => s.name);
  }

  it('two unnamed sheets (one conditional sheet skipped) are Sheet1 and Sheet2', async () => {
    expect(await names([unnamed, false, unnamed])).toEqual(['Sheet1', 'Sheet2']);
  });

  it('explicit names are kept and skipped when numbering', async () => {
    expect(await names([{ ...people, name: 'Sales' }, unnamed])).toEqual(['Sales', 'Sheet1']);
    expect(await names([{ ...people, name: 'Sheet2' }, unnamed, unnamed])).toEqual(['Sheet2', 'Sheet1', 'Sheet3']);
  });

  it('names are compared case-insensitively', async () => {
    expect(await names([{ ...people, name: 'sheet1' }, unnamed])).toEqual(['sheet1', 'Sheet2']);
  });

  it('one unnamed sheet is still Sheet1', async () => {
    expect(await names([unnamed])).toEqual(['Sheet1']);
  });

  it('a blocks sheet without a name is numbered the same way', async () => {
    expect(await names([unnamed, { blocks: [people] }])).toEqual(['Sheet1', 'Sheet2']);
  });

  describe('sheet specs that are not plain objects (read as 1.0.0 reads them)', () => {
    const cols = [{ title: 'N', key: 'n' }];
    const rows = [{ n: 'Ada' }];
    class WithGetters {
      get columns() {
        return cols;
      }
      get data() {
        return rows;
      }
    }
    class BlocksGetter {
      get blocks() {
        return [{ columns: cols, data: rows }];
      }
    }
    const kinds: Array<[string, () => object]> = [
      ['a class instance with getters', () => new WithGetters()],
      ['an object with columns and data on its prototype', () => Object.create({ columns: cols, data: rows })],
      ['an object with non-enumerable own columns and data', () => Object.defineProperties({}, { columns: { value: cols }, data: { value: rows } })],
      ['a class instance with a blocks getter', () => new BlocksGetter()],
      ['an object with non-enumerable own blocks', () => Object.defineProperties({}, { blocks: { value: [{ columns: cols, data: rows }] } })],
    ];
    const spec = (make: () => object) => make() as Parameters<typeof exportWorkbook>[0]['sheets'][number];

    it.each(kinds)('%s, as the single sheet, is Sheet1 with its data', async (_label, make) => {
      const { blob } = await exportWorkbook({ sheets: [spec(make)] }, { download: false });
      const { workbook } = await read(blob as Blob);
      expect(workbook.sheets.map((s) => s.name)).toEqual(['Sheet1']);
      expect(await values(blob)).toEqual([['N'], ['Ada']]);
    });

    it.each(kinds)('%s, among named sheets, takes the lowest free name', async (_label, make) => {
      expect(await names([{ ...people, name: 'Sales' }, spec(make), { ...people, name: 'sheet1' }])).toEqual(['Sales', 'Sheet2', 'sheet1']);
    });

    it.each(kinds)('%s, among several unnamed sheets, is numbered in order', async (_label, make) => {
      expect(await names([spec(make), unnamed, spec(make)])).toEqual(['Sheet1', 'Sheet2', 'Sheet3']);
    });

    it('the caller\'s sheet specs are not changed', async () => {
      const plain = { ...people };
      const instance = new WithGetters();
      const named = { ...people, name: 'Sales' };
      await exportWorkbook({ sheets: [plain, instance, named] }, { download: false });
      expect(Object.keys(plain)).toEqual(['columns', 'data']);
      expect(Object.getOwnPropertyNames(instance)).toEqual([]);
      expect(named.name).toBe('Sales');
    });

    it('a name getter on the prototype is not read (as 1.0.0), even one that throws', async () => {
      const nameThrows = Object.create(
        {
          get name(): string {
            throw new Error('name getter');
          },
        },
        { columns: { value: cols, enumerable: true }, data: { value: rows, enumerable: true } },
      );
      const nameNumber = Object.create({ get name() { return 5; } }, { columns: { value: cols, enumerable: true }, data: { value: rows, enumerable: true } });
      expect(await names([nameThrows])).toEqual(['Sheet1']);
      expect(await names([nameNumber, unnamed])).toEqual(['Sheet1', 'Sheet2']);
    });

    it('an own name getter that throws rejects with its error; a non-string own name is INVALID_SHEET_NAME (as 1.0.0)', async () => {
      const throwing = {
        ...people,
        get name(): string {
          throw new Error('name getter');
        },
      };
      await expect(exportWorkbook({ sheets: [throwing] }, { download: false })).rejects.toThrow('name getter');
      const err = await exportWorkbook({ sheets: [{ ...people, name: 5 as never }, unnamed] }, { download: false }).catch((e: unknown) => e);
      expect((err as { code?: string }).code).toBe('INVALID_SHEET_NAME');
    });
  });

  it('two equal explicit names still reject with DUPLICATE_SHEET_NAME', async () => {
    const err = await exportWorkbook({ sheets: [{ ...people, name: 'A' }, { ...people, name: 'A' }] }, { download: false }).catch((e: unknown) => e);
    expect(isExcelError(err)).toBe(true);
    expect((err as { code?: string }).code).toBe('DUPLICATE_SHEET_NAME');
  });

  it('activeSheet indexes the remaining sheets', async () => {
    const { blob } = await exportWorkbook({ sheets: [unnamed, null, { ...people, data: [{ name: 'Grace', age: 85 }] }], activeSheet: 1 }, { download: false });
    const { workbook } = await read(blob as Blob);
    expect(workbook.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Sheet2']);
    expect(workbook.activeSheet).toBe(1);
    expect(await values(blob, 1)).toEqual([['Name', 'Age'], ['Grace', 85]]);
  });
});

// RDE-9 item 4: a filename that is not a string is refused before anything is built.
describe('filename check', () => {
  it.each(['exportDataset', 'exportWorkbook'] as const)('%s: a number rejects with a TypeError naming filename, before building', async (fn) => {
    const onProgress = vi.fn();
    const value = vi.fn((r: { name: string }) => r.name);
    const ds = { columns: [{ title: 'Name', value }], data: [{ name: 'Ada' }] };
    const options = { filename: 42 as never, download: false, onProgress };
    const err = await (fn === 'exportDataset' ? exportDataset(ds, options) : exportWorkbook({ sheets: [ds] }, options)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect((err as Error).message).toMatch(/filename must be a string/);
    expect(onProgress).not.toHaveBeenCalled();
    expect(value).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'export.xlsx'],
    [null, 'export.xlsx'],
    ['', 'export.xlsx'],
    ['  ', 'export.xlsx'],
    ['report.XLSX', 'report.XLSX'],
  ] as const)('%j still gives %s', async (filename, expected) => {
    const result = await exportDataset(people, { filename: filename as string | undefined, download: false });
    expect(result.filename).toBe(expected);
  });
});

// A String object worked as a filename on 1.0.0 (it was only trimmed), so it keeps working:
// the download name is exactly 1.0.0's, and nothing after the check sees the object.
describe('filename check: String objects', () => {
  class NamedString extends String {}
  const stringObjects: Array<[string, () => unknown, string, string]> = [
    // label, filename, name as xlsx, name as csv (both as 1.0.0 gives them)
    ["new String('x.xlsx')", () => new String('x.xlsx'), 'x.xlsx', 'x.xlsx.csv'],
    ["new String('')", () => new String(''), 'export.xlsx', 'export.csv'],
    ["new String('  ')", () => new String('  '), 'export.xlsx', 'export.csv'],
    ["new String(' Report.XLSX ')", () => new String(' Report.XLSX '), 'Report.XLSX', 'Report.XLSX.csv'],
    ['a String subclass instance', () => new NamedString('sub'), 'sub.xlsx', 'sub.csv'],
    // From another realm (an iframe in a browser): instanceof String is false there.
    ['a String object from another realm', () => runInNewContext("new String('realm.xlsx')"), 'realm.xlsx', 'realm.xlsx.csv'],
  ];

  it.each(stringObjects)('%s: exportDataset and exportWorkbook download under 1.0.0\'s name', async (_label, make, xlsx, csv) => {
    const a = await exportDataset(people, { filename: make() as string });
    const b = await exportWorkbook({ sheets: [people] }, { filename: make() as string, format: 'csv' });
    expect([a.filename, b.filename]).toEqual([xlsx, csv]);
    expect(downloadMock.mock.calls.map((c) => c[1])).toEqual([xlsx, csv]);
    for (const [, name] of downloadMock.mock.calls) expect(typeof name).toBe('string');
  });

  it('the cross-realm stand-in really is another realm\'s String object', () => {
    const value = runInNewContext("new String('realm.xlsx')") as unknown;
    expect(value instanceof String).toBe(false);
    expect(Object.prototype.toString.call(value)).toBe('[object String]');
  });

  it.each([
    ['a number', 42],
    ['a boolean', true],
    ['a plain object', {}],
    ['an object that only claims to be a String', { [Symbol.toStringTag]: 'String' }],
    ['an array', ['a.xlsx']],
    ['a symbol', Symbol('a')],
    ['a function', () => 'a.xlsx'],
  ])('%s still rejects with a TypeError before building', async (_label, filename) => {
    const onProgress = vi.fn();
    const value = vi.fn((r: { name: string }) => r.name);
    const ds = { columns: [{ title: 'Name', value }], data: [{ name: 'Ada' }] };
    for (const run of [
      () => exportDataset(ds, { filename: filename as never, download: false, onProgress }),
      () => exportWorkbook({ sheets: [ds] }, { filename: filename as never, download: false, onProgress }),
    ]) {
      const err = await run().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(TypeError);
      expect((err as Error).message).toMatch(/filename must be a string/);
    }
    expect(onProgress).not.toHaveBeenCalled();
    expect(value).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });
});

// The guard is javascript-excel's default; these fail if an export path ever turns it off by default.
describe('CSV formula guard', () => {
  const guarded = { columns: [{ title: 'Text', key: 't' }, { title: 'N', key: 'n', type: 'number' as const }], data: FORMULA_LIKE.map((t) => ({ t, n: -5 })) };

  async function fields(blob: unknown): Promise<string[][]> {
    return csvRows(await (blob as Blob).text()).slice(1);
  }

  it('CSV exports guard formula-like text by default (exportDataset)', async () => {
    const on = await exportDataset(guarded, { format: 'csv', download: false });
    expect(await fields(on.blob)).toEqual(FORMULA_LIKE.map((t) => [`'${t}`, '-5']));
    const off = await exportDataset(guarded, { format: 'csv', download: false, csv: { escapeFormulas: false } });
    expect(await fields(off.blob)).toEqual(FORMULA_LIKE.map((t) => [t, '-5']));
  });

  it('CSV exports guard formula-like text by default (exportWorkbook)', async () => {
    const on = await exportWorkbook({ sheets: [guarded] }, { format: 'csv', download: false });
    expect(await fields(on.blob)).toEqual(FORMULA_LIKE.map((t) => [`'${t}`, '-5']));
    const off = await exportWorkbook({ sheets: [guarded] }, { format: 'csv', download: false, csv: { escapeFormulas: false } });
    expect(await fields(off.blob)).toEqual(FORMULA_LIKE.map((t) => [t, '-5']));
  });

  it('xlsx writes formula-like text as string cells, never as formulas', async () => {
    const { blob } = await exportDataset(guarded, { download: false });
    const { workbook } = await read(blob as Blob);
    const cells = workbook.sheets[0]!.rows!.slice(1).map((r) => r![0]!);
    expect(cells.map((c) => c.value)).toEqual(FORMULA_LIKE);
    for (const c of cells) expect(c.formula).toBeUndefined();
  });
});

describe('resolveFilename', () => {
  it.each([
    [undefined, 'xlsx', 'export.xlsx'],
    ['  ', 'xlsx', 'export.xlsx'],
    ['report', 'xlsx', 'report.xlsx'],
    ['report.xlsx', 'xlsx', 'report.xlsx'],
    ['REPORT.XLSX', 'xlsx', 'REPORT.XLSX'],
    ['report.csv', 'xlsx', 'report.csv.xlsx'],
    ['data', 'csv', 'data.csv'],
  ] as const)('%j as %s -> %s', (name, format, expected) => {
    expect(resolveFilename(name, format)).toBe(expected);
  });
});
