// Minimal ZIP reader/writer using the platform's deflate streams (no dependencies).
const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const MAX_TOTAL = 800 * 1024 * 1024; // refuse absurd expansion (zip bombs)

async function pipe(data, stream, limit = Infinity) {
  const reader = new Blob([data]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel(); throw new Error('The file expands to too much data.'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/** Returns {names, has(name), read(name) -> Uint8Array, text(name) -> string}. */
export function unzip(buffer) {
  const bytes = new Uint8Array(buffer), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This is not a valid Excel (.xlsx) file.');
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const entries = new Map();
  const dec = new TextDecoder();
  for (let i = 0; i < count && dv.getUint32(p, true) === 0x02014b50; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
    entries.set(name.toLowerCase(), { name, method, csize, usize, local });
    p += 46 + nlen + xlen + clen;
  }
  let total = 0;
  const get = (name) => entries.get(name.replace(/^\//, '').toLowerCase());
  async function read(name) {
    const e = get(name);
    if (!e) return null;
    const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
    const raw = bytes.subarray(start, start + e.csize);
    let out;
    if (e.method === 0) out = raw;
    else if (e.method === 8) out = await pipe(raw, new DecompressionStream('deflate-raw'), MAX_TOTAL - total);
    else throw new Error('Unsupported compression in file.');
    total += out.length;
    return out;
  }
  return {
    names: [...entries.values()].map((e) => e.name),
    has: (n) => !!get(n),
    read,
    text: async (n) => { const d = await read(n); return d && dec.decode(d); },
  };
}

/** files: [{name, data: string | Uint8Array}] -> Uint8Array */
export async function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const name = enc.encode(f.name);
    const packed = await pipe(data, new CompressionStream('deflate-raw'));
    const method = packed.length < data.length ? 8 : 0;
    const body = method ? packed : data;
    const crc = crc32(data);
    const header = (sig, extra) => {
      const h = new DataView(new ArrayBuffer(extra ? 46 : 30));
      h.setUint32(0, sig, true);
      let o = 4;
      if (extra) { h.setUint16(o, 20, true); o += 2; }
      for (const [v, n] of [[20, 2], [0x800, 2], [method, 2], [time, 2], [date, 2], [crc, 4], [body.length, 4], [data.length, 4], [name.length, 2]]) {
        if (n === 2) h.setUint16(o, v, true); else h.setUint32(o, v, true);
        o += n;
      }
      if (extra) h.setUint32(42, offset, true);
      return new Uint8Array(h.buffer);
    };
    const local = header(0x04034b50, false);
    central.push(header(0x02014b50, true), name);
    parts.push(local, name, body);
    offset += local.length + name.length + body.length;
  }
  const csize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, csize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}
