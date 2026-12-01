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
    if (event.origin !== origin || event.source !== window.parent) return;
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
