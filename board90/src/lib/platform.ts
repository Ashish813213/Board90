// Bridge to Electron (window.board90), the Android app (Capacitor) and plain-browser fallbacks.
import { Capacitor } from '@capacitor/core';
import { DEFAULT_MODEL, openaiChat, runTask, transcribeAudio } from '../../server/tasks.mjs';

interface Bridge {
  printToPDF(name?: string): Promise<string | null>;
  saveFile(name: string, content: string): Promise<string | null>;
  openFile(): Promise<string | null>;
  ai(req: unknown): Promise<any>;
  onMenu(cb: (ch: string) => void): void;
  appVersion: string;
}
declare global { interface Window { board90?: Bridge } }

export const isElectron = () => typeof window !== 'undefined' && !!window.board90;
export const isNative = () => Capacitor.isNativePlatform();
export const platformName = () => (isElectron() ? 'Desktop app' : isNative() ? 'Android app' : 'Web app');

// Android build: the OpenAI key is baked in (scrambled) at build time. A key typed into Settings overrides it.
declare const __BOARD90_EMBEDDED__: string;
function embeddedKey(): string {
  const s = typeof __BOARD90_EMBEDDED__ === 'string' ? __BOARD90_EMBEDDED__ : '';
  if (!s) return '';
  try {
    const [saltHex, dataB64] = s.split('.');
    const salt = saltHex.match(/../g)!.map((h) => parseInt(h, 16));
    const bytes = Uint8Array.from(atob(dataB64.split('').reverse().join('')), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes.map((b, i) => b ^ salt[i % salt.length]));
  } catch { return ''; }
}
export const hasBuiltInKey = () => !!embeddedKey();

const KEY_SLOT = 'board90.openaiKey';
export function getDeviceKey(): string {
  try { return localStorage.getItem(KEY_SLOT) || embeddedKey(); } catch { return embeddedKey(); }
}
export function setDeviceKey(key: string) {
  try { if (key) localStorage.setItem(KEY_SLOT, key.trim()); else localStorage.removeItem(KEY_SLOT); } catch { /* storage blocked */ }
}

export async function saveFile(name: string, content: string, mime = 'application/json') {
  if (window.board90) return window.board90.saveFile(name, content);
  if (isNative()) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const { uri } = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
    // Opens Android's share sheet: save to Files / Drive, or send on WhatsApp.
    await Share.share({ title: name, files: [uri] }).catch(() => undefined);
    return name;
  }
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return name;
}

export function openFile(): Promise<string | null> {
  if (window.board90) return window.board90.openFile();
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    if (!isNative()) input.accept = '.json,application/json';
    input.onchange = async () => resolve(input.files?.[0] ? await input.files[0].text() : null);
    input.click();
  });
}

export async function printPage(name?: string) {
  if (window.board90) return window.board90.printToPDF(name);
  if (isNative()) {
    alert('Printing works in the desktop or web app. On the phone, read it on screen, or take a backup and print from the computer.');
    return null;
  }
  window.print();
  return null;
}

export async function ai<T = any>(task: string, payload: unknown = {}): Promise<T> {
  let out: any;
  if (window.board90) out = await window.board90.ai({ task, payload });
  else if (isNative()) {
    const key = getDeviceKey();
    if (task === 'status') out = { ok: !!key, model: DEFAULT_MODEL };
    else if (!key) out = { error: 'AI is off: add your OpenAI key in Settings' };
    else if (task === 'transcribe') {
      // Multipart upload: use the WebView's own fetch, not Capacitor's patched one (OpenAI allows CORS).
      const w = window as unknown as { CapacitorWebFetch?: typeof fetch };
      const webFetch = (w.CapacitorWebFetch ?? fetch).bind(window);
      out = await transcribeAudio(key, (payload as { audio?: string })?.audio ?? '', webFetch).catch((e) => ({ error: String(e.message || e) }));
    } else out = await runTask({ task, payload }, (m, json) => openaiChat(key, DEFAULT_MODEL, m, json)).catch((e) => ({ error: String(e.message || e) }));
  } else {
    const r = await fetch('./api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task, payload }) });
    out = await r.json().catch(() => ({ error: `AI unavailable (${r.status})` }));
  }
  if (out?.error) throw new Error(out.error);
  return out as T;
}

export async function sha256(text: string) {
  const bytes = new TextEncoder().encode(text);
  // crypto.subtle only exists on https/localhost; over plain-http LAN use the JS fallback (same output).
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256js(bytes);
}

function sha256js(msg: Uint8Array): string {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = msg.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 4, (len * 8) >>> 0);
  dv.setUint32(total - 8, Math.floor((len * 8) / 2 ** 32));
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}
export const _sha256js = (t: string) => sha256js(new TextEncoder().encode(t));
