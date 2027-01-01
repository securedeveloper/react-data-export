import { isDev } from '../src/export';

// isDev() reads `process.env.NODE_ENV` so that bundlers can replace it. Here,
// in Node, `process` is swapped for the duration of one synchronous call.
function withProcess(value: unknown, absent = false): boolean {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'process')!;
  if (absent) delete (globalThis as { process?: unknown }).process;
  else Object.defineProperty(globalThis, 'process', { value, configurable: true, writable: true });
  try {
    return isDev();
  } finally {
    Object.defineProperty(globalThis, 'process', saved);
  }
}

describe('isDev (RDE-7)', () => {
  it('no process (a browser without a bundler): false, without throwing', () => {
    expect(withProcess(undefined, true)).toBe(false);
  });

  it('process without NODE_ENV: true', () => {
    expect(withProcess({ env: {} })).toBe(true);
  });

  it("NODE_ENV 'production': false", () => {
    expect(withProcess({ env: { NODE_ENV: 'production' } })).toBe(false);
  });

  it('process without env: false, without throwing', () => {
    expect(withProcess({})).toBe(false);
  });
});
