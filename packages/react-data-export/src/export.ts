// exportDataset / exportWorkbook (docs/api.md §4). Every step is a
// javascript-excel call: fromDataset/fromDatasets build, toBlob/toCsvBlob
// write, javascript-excel/dom's download saves. Nothing here touches a
// browser global at import time.
import {
  fromDataset,
  fromDatasets,
  toBlob,
  type BlobType,
  type Dataset,
  type DatasetBlock,
  type DatasetOptions,
  type DocProperties,
  type ExcelWarning,
  type Progress,
  type Sheet,
  type WriteOptions,
} from 'javascript-excel';
import { toCsvBlob, type CsvWriteOptions } from 'javascript-excel/csv';
import { download as saveFile } from 'javascript-excel/dom';

export type ExportFormat = 'xlsx' | 'csv';

export interface ExportOptions {
  /** File name, a string. The extension for `format` is appended unless the name already ends with it. Default 'export'. */
  filename?: string | undefined;
  /** Default 'xlsx'. */
  format?: ExportFormat | undefined;
  /** Default true: start a browser download. false: only build the file and return it in the result. */
  download?: boolean | undefined;
  /** Passed to javascript-excel's toBlob (xlsx). */
  write?: Omit<WriteOptions, 'signal' | 'onProgress'> | undefined;
  /** Passed to javascript-excel's toCsvBlob (csv). */
  csv?: CsvWriteOptions | undefined;
  /** Workbook document properties; xlsx only. */
  properties?: DocProperties | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((p: Progress) => void) | undefined;
}

export interface ExportResult {
  /** The file, as produced by toBlob / toCsvBlob (a Blob wherever DOM types exist). */
  blob: BlobType;
  /** The final file name, extension included. */
  filename: string;
  format: ExportFormat;
  /** Warnings collected from fromDataset/fromDatasets; also delivered to onWarning. */
  warnings: ExcelWarning[];
}

/** One sheet: a single dataset, or several stacked blocks (fromDatasets). */
export type SheetSpec<T> =
  | (Dataset<T> & DatasetOptions<T>)
  | ({ blocks: Array<DatasetBlock<any>>; gap?: number | undefined } & DatasetOptions<any>);

export interface WorkbookSpec {
  /** Falsy entries are skipped (conditional sheets). */
  sheets: Array<SheetSpec<any> | null | false | undefined>;
  /** Index into the remaining sheets. Default 0. */
  activeSheet?: number | undefined;
}

const EXPORT_KEYS = ['filename', 'format', 'download', 'write', 'csv', 'properties', 'signal', 'onProgress'] as const;

/** Splits ExportOptions from the builder options passed alongside them. Internal (also used by table.ts). */
export function splitOptions<O extends object>(options: O): { exportOptions: ExportOptions; rest: Omit<O, (typeof EXPORT_KEYS)[number]> } {
  const exportOptions: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(options)) {
    if ((EXPORT_KEYS as readonly string[]).includes(k)) exportOptions[k] = v;
    else rest[k] = v;
  }
  return { exportOptions: exportOptions as ExportOptions, rest: rest as Omit<O, (typeof EXPORT_KEYS)[number]> };
}

/** Internal. */
export function formatOf(options: ExportOptions): ExportFormat {
  const format = options.format ?? 'xlsx';
  if (format !== 'xlsx' && format !== 'csv') {
    throw new TypeError(`react-data-export: unknown format ${JSON.stringify(format)}; expected 'xlsx' or 'csv'`);
  }
  return format;
}

/**
 * Internal: the options with `filename` checked before anything is built. A
 * string, `undefined` or `null` (the default name) passes. A String object
 * (`new String(...)`, a subclass, or one from another realm such as an iframe)
 * passes as its string value, so nothing after this check sees the object.
 * Anything else (untyped callers) is refused with a TypeError.
 */
export function checkFilename<O extends ExportOptions>(options: O): O {
  const given: unknown = (options as { filename?: unknown }).filename;
  if (given === undefined || given === null || typeof given === 'string') return options;
  if (typeof given === 'object') {
    let value: string | undefined;
    try {
      // Succeeds only for real String objects, whatever their realm.
      value = String.prototype.valueOf.call(given);
    } catch {
      value = undefined;
    }
    if (value !== undefined) return { ...options, filename: value };
  }
  throw new TypeError(`react-data-export: filename must be a string, got ${typeof given}`);
}

// Declared here, not through @types/node: consumers' types must not depend on Node's.
declare const process: { env: Record<string, string | undefined> };

/**
 * Internal: whether development diagnostics are shown. Written as the plain
 * `process.env.NODE_ENV` so that bundlers (Vite, webpack, Rspack, Parcel,
 * esbuild with `define`, Next.js) replace it with the build's mode; a guard
 * on whether `process` exists would stay false in browsers, where bundlers
 * leave `process` itself undefined. Without a bundler and without `process` (a
 * plain module script) the read throws and there are no diagnostics. In
 * Node they show unless NODE_ENV is 'production'.
 */
export function isDev(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
}

/** `filename` plus the format's extension, unless it already ends with it. */
export function resolveFilename(filename: string | undefined, format: ExportFormat): string {
  const ext = `.${format}`;
  const base = (filename ?? '').trim() || 'export';
  return base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
}

/** Internal. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
  }
}

/**
 * Internal: the start of every export (dataset, workbook, table). Checks the
 * signal, yields once, and checks it again before anything is built.
 *
 * The yield matters for CSV: toCsvBlob is synchronous, so without it a CSV
 * export (build, write, download) would finish inside the caller's turn. An
 * export started in an effect under React 18/19 StrictMode would then
 * download before the simulated unmount could abort it, giving two files.
 * xlsx already awaits toBlob, so this only changes when CSV work starts.
 */
export async function startExport(signal: AbortSignal | undefined): Promise<void> {
  throwIfAborted(signal);
  await Promise.resolve();
  throwIfAborted(signal);
}

/** Wraps onWarning so every warning is also collected for the result. Internal. */
export function collecting(
  warnings: ExcelWarning[],
  onWarning: ((w: ExcelWarning) => void) | undefined,
): (w: ExcelWarning) => void {
  return (w) => {
    warnings.push(w);
    onWarning?.(w);
  };
}

/** Write (toBlob / toCsvBlob), then download unless `download: false`. Internal. */
export async function writeAndSave(
  sheets: Sheet[],
  activeSheet: number | undefined,
  warnings: ExcelWarning[],
  options: ExportOptions,
  format: ExportFormat,
): Promise<ExportResult> {
  const { signal } = options;
  throwIfAborted(signal);
  let blob: BlobType;
  if (format === 'csv') {
    blob = toCsvBlob(sheets[0] as Sheet, options.csv);
  } else {
    blob = await toBlob(
      { sheets, activeSheet, properties: options.properties },
      { ...options.write, signal, onProgress: options.onProgress },
    );
  }
  throwIfAborted(signal);
  const filename = resolveFilename(options.filename, format);
  if (options.download !== false) saveFile(blob, filename);
  return { blob, filename, format, warnings };
}

/** Builds one sheet from a dataset and exports it as .xlsx or .csv. */
export async function exportDataset<T>(
  dataset: Dataset<T>,
  options: ExportOptions & DatasetOptions<T> = {},
): Promise<ExportResult> {
  const split = splitOptions(options);
  const { rest } = split;
  const format = formatOf(split.exportOptions);
  const exportOptions = checkFilename(split.exportOptions);
  await startExport(exportOptions.signal);
  const warnings: ExcelWarning[] = [];
  const sheet = fromDataset(dataset, { ...rest, onWarning: collecting(warnings, rest.onWarning) });
  return writeAndSave([sheet], undefined, warnings, exportOptions, format);
}

/**
 * Internal: the name for each sheet, from the sheet options as the builders get
 * them. A sheet without `name` gets the lowest `Sheet<n>` not taken by an
 * explicit name or an earlier unnamed sheet (compared case-insensitively, as
 * Excel does); otherwise every unnamed sheet would default to `Sheet1`.
 * Explicit names are kept as given (undefined here means "keep the option").
 */
function sheetNames(options: Array<{ name?: unknown }>): Array<string | undefined> {
  const taken = new Set<string>();
  for (const o of options) if (typeof o.name === 'string') taken.add(o.name.toLowerCase());
  let n = 1;
  return options.map((o) => {
    if (o.name !== undefined) return undefined;
    while (taken.has(`sheet${n}`)) n++;
    taken.add(`sheet${n}`);
    return `Sheet${n}`;
  });
}

/** Builds every sheet of `spec` (falsy entries skipped) and exports the workbook. */
export async function exportWorkbook(spec: WorkbookSpec, given: ExportOptions = {}): Promise<ExportResult> {
  const format = formatOf(given);
  const options = checkFilename(given);
  const specs = spec.sheets.filter((s): s is SheetSpec<any> => Boolean(s));
  if (format === 'csv' && specs.length !== 1) {
    throw new TypeError(`react-data-export: a CSV file holds one sheet; this workbook has ${specs.length}`);
  }
  await startExport(options.signal);
  const warnings: ExcelWarning[] = [];
  // Each spec is read as before (getters and prototype properties included,
  // the rest as own enumerable sheet options) and never changed; only the
  // options passed to the builder get a default name.
  const parts = specs.map((s) => {
    if ('blocks' in s) {
      const { blocks, ...sheetOptions } = s;
      return { blocks, sheetOptions };
    }
    const { columns, data, ...sheetOptions } = s;
    return { dataset: { columns, data }, sheetOptions };
  });
  const names = sheetNames(parts.map((p) => p.sheetOptions));
  const sheets = parts.map((p, i) => {
    const name = names[i];
    const sheetOptions = name === undefined ? p.sheetOptions : { ...p.sheetOptions, name };
    const onWarning = collecting(warnings, sheetOptions.onWarning);
    return 'blocks' in p ? fromDatasets(p.blocks, { ...sheetOptions, onWarning }) : fromDataset(p.dataset, { ...sheetOptions, onWarning });
  });
  return writeAndSave(sheets, spec.activeSheet, warnings, options, format);
}
