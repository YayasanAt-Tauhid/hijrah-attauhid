import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LEGACY_POLYFILL_SCRIPT } from "./legacyPolyfills";

type Saved = { target: object; name: string; desc: PropertyDescriptor | undefined };

const TARGETS: Array<[object, string]> = [
  [Object, "hasOwn"],
  [Array.prototype, "at"],
  [String.prototype, "at"],
  [Array.prototype, "findLast"],
  [Array.prototype, "findLastIndex"],
];

describe("polyfill browser lama", () => {
  let saved: Saved[] = [];

  beforeEach(() => {
    // Simulasikan Chrome 91: fungsi-fungsi ini belum ada.
    saved = TARGETS.map(([target, name]) => {
      const desc = Object.getOwnPropertyDescriptor(target, name);
      delete (target as Record<string, unknown>)[name];
      return { target, name, desc };
    });
  });

  afterEach(() => {
    for (const { target, name, desc } of saved) {
      delete (target as Record<string, unknown>)[name];
      if (desc) Object.defineProperty(target, name, desc);
    }
  });

  it("menambahkan Object.hasOwn yang dipakai deserializer seroval", () => {
    expect((Object as { hasOwn?: unknown }).hasOwn).toBeUndefined();
    new Function(LEGACY_POLYFILL_SCRIPT)();
    const hasOwn = (Object as unknown as { hasOwn: (o: unknown, k: PropertyKey) => boolean }).hasOwn;
    expect(hasOwn({ a: 1 }, "a")).toBe(true);
    expect(hasOwn({ a: 1 }, "toString")).toBe(false);
    expect(hasOwn(Object.create(null), "x")).toBe(false);
    expect(() => hasOwn(null, "a")).toThrow(TypeError);
    expect(Object.getOwnPropertyDescriptor(Object, "hasOwn")?.enumerable).toBe(false);
  });

  it("menambahkan at, findLast, findLastIndex", () => {
    new Function(LEGACY_POLYFILL_SCRIPT)();
    const arr = [1, 2, 3, 4] as unknown as {
      at: (i: number) => number | undefined;
      findLast: (f: (v: number) => boolean) => number | undefined;
      findLastIndex: (f: (v: number) => boolean) => number;
    };
    expect(arr.at(-1)).toBe(4);
    expect(arr.at(0)).toBe(1);
    expect(arr.at(9)).toBeUndefined();
    expect(("abc" as unknown as { at: (i: number) => string }).at(-1)).toBe("c");
    expect(arr.findLast((v) => v % 2 === 1)).toBe(3);
    expect(arr.findLastIndex((v) => v > 10)).toBe(-1);
  });

  it("tidak menimpa implementasi bawaan browser modern", () => {
    const asli = () => true;
    Object.defineProperty(Object, "hasOwn", { value: asli, configurable: true, writable: true });
    new Function(LEGACY_POLYFILL_SCRIPT)();
    expect((Object as unknown as { hasOwn: unknown }).hasOwn).toBe(asli);
  });

  it("disisipkan inline di head root sebelum bundle aplikasi", () => {
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toContain("LEGACY_POLYFILL_SCRIPT");
    expect(root).toMatch(/scripts:\s*\[\s*\{\s*children:\s*LEGACY_POLYFILL_SCRIPT/);
  });
});
