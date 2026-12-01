/**
 * Polyfill kecil untuk browser lama (mis. Chrome/WebView 91 di Android 11).
 *
 * Deserializer server function TanStack Start (seroval) memanggil
 * `Object.hasOwn` (baru ada di Chrome 93 / Safari 15.4). Tanpa polyfill ini,
 * setiap panggilan server function di browser lama gagal dengan
 * "Seroval Error (step: 3)" — contohnya tombol bayar Midtrans di portal ortu.
 *
 * Skrip ini disisipkan inline di <head> (lihat src/routes/__root.tsx) supaya
 * berjalan sebelum bundle aplikasi. Hanya menambal fungsi yang belum ada;
 * di browser modern tidak mengubah apa pun.
 */
export const LEGACY_POLYFILL_SCRIPT = `(function () {
  var define = function (target, name, value) {
    if (typeof target[name] === "function") return;
    Object.defineProperty(target, name, {
      value: value,
      writable: true,
      configurable: true,
      enumerable: false
    });
  };
  define(Object, "hasOwn", function hasOwn(obj, key) {
    if (obj == null) throw new TypeError("Cannot convert undefined or null to object");
    return Object.prototype.hasOwnProperty.call(Object(obj), key);
  });
  var at = function at(index) {
    var len = this.length >>> 0;
    var n = Math.trunc(Number(index)) || 0;
    if (n < 0) n += len;
    if (n < 0 || n >= len) return undefined;
    return this[n];
  };
  define(Array.prototype, "at", at);
  define(String.prototype, "at", function (index) {
    return at.call(String(this), index);
  });
  define(Array.prototype, "findLast", function findLast(fn, thisArg) {
    for (var i = (this.length >>> 0) - 1; i >= 0; i--) {
      if (fn.call(thisArg, this[i], i, this)) return this[i];
    }
    return undefined;
  });
  define(Array.prototype, "findLastIndex", function findLastIndex(fn, thisArg) {
    for (var i = (this.length >>> 0) - 1; i >= 0; i--) {
      if (fn.call(thisArg, this[i], i, this)) return i;
    }
    return -1;
  });
})();`;
