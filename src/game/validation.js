// ----------------------------------------------------------------- yardimcilar
// Gelen mesaj obje degilse bos obje ver: destructuring asla patlamaz.
export const safeObj = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : {});
export const asStr = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);
export const asInt = (v) => (Number.isInteger(v) ? v : null);

// Her socket handler'ini sarar: icerde ne patlarsa patlasin surec olmez.
export function guard(name, fn) {
  return (...args) => {
    const cb = typeof args[args.length - 1] === "function" ? args[args.length - 1] : null;
    try {
      return fn(...args);
    } catch (err) {
      console.error(`[handler hatasi: ${name}]`, err?.message || err);
      try { cb && cb({ ok: false, error: "Sunucu hatası" }); } catch {}
    }
  };
}
