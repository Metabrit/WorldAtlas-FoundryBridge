// Embed mode: run read-only inside a host page (e.g. a FoundryVTT module) via
// ?wa-embed=1&origin=<encoded host origin>. A world is pushed over postMessage
// and held in memory only — IndexedDB, sync and the service worker stay off, so
// the host's copy of WorldAtlas can never be read or overwritten from here.
import * as store from './store.js';
import { route } from './app.js';
import { parseStatblock } from './statblocks.js';
import { findTables, parseTable } from './tables.js';

export const BRIDGE_VERSION = 1;

const params = new URLSearchParams(location.search);

export function isEmbed() {
  return params.get('wa-embed') === '1' && !!params.get('origin');
}

// A sandboxed iframe without allow-same-origin has an opaque origin: touching
// localStorage or indexedDB throws. In embed mode the app must never reach real
// storage anyway, so give it an in-memory shim. This runs at module evaluation,
// before app.js's body (which imports this file first).
if (isEmbed()) {
  const mem = new Map();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => void mem.set(k, String(v)),
      removeItem: (k) => void mem.delete(k),
      clear: () => mem.clear(),
      key: (i) => [...mem.keys()][i] ?? null,
      get length() { return mem.size; },
    },
  });
}

// Whitelist of functions the host may call over the bridge.
const RPC_FNS = {
  parseStatblock: (src) => parseStatblock(src),
  parseTables: (body) => {
    const lines = String(body || '').split('\n');
    return findTables(body).map((t) => parseTable(lines.slice(t.start, t.end)));
  },
};

export function startEmbed() {
  const origin = params.get('origin');
  store.setReadOnly(true);
  addEventListener('message', (event) => {
    // Origin is the security boundary: only the host origin named in the URL
    // may talk to us. No window.parent check — the host may detach this app
    // into its own OS window (e.g. a FoundryVTT pop-out), making the sender a
    // window that is neither parent nor top.
    if (event.origin !== origin) return;
    const data = event.data;
    if (!data || data.waBridge !== BRIDGE_VERSION) return;
    const reply = (msg) => event.source.postMessage({ waBridge: BRIDGE_VERSION, ...msg }, event.origin);

    if (data.type === 'hello') { reply({ type: 'ready', version: BRIDGE_VERSION }); return; }

    if (data.type === 'loadWorld') {
      try {
        const body = data.payload;
        for (const s of ['worlds', 'articles', 'maps']) {
          store.data[s].clear();
          for (const r of body[s] || []) store.data[s].set(r.id, r);
        }
        route({ keepScroll: true });
        reply({ type: 'loaded', id: data.id });
      } catch (e) {
        reply({ type: 'error', id: data.id, message: String(e.message || e) });
      }
      return;
    }

    if (data.type === 'rpc') {
      const fn = RPC_FNS[data.fn];
      if (!fn) { reply({ type: 'rpcError', id: data.id, message: `unknown fn: ${data.fn}` }); return; }
      try { reply({ type: 'rpcResult', id: data.id, payload: fn(data.args) }); }
      catch (e) { reply({ type: 'rpcError', id: data.id, message: String(e.message || e) }); }
    }
  });
}
