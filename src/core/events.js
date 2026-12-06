// Event bus (Observer pattern). Domain code publishes events; subscribers
// (evidence ledger, live dashboard stream, alerting) react independently.
export class EventBus {
  #subs = new Map();
  subscribe(pattern, fn) {
    const list = this.#subs.get(pattern) || [];
    list.push(fn); this.#subs.set(pattern, list);
    return () => this.#subs.set(pattern, (this.#subs.get(pattern) || []).filter(f => f !== fn));
  }
  publish(type, payload = {}, actor = 'system') {
    const evt = { type, payload, actor, at: new Date().toISOString() };
    for (const [pattern, fns] of this.#subs) {
      if (pattern === '*' || type === pattern || (pattern.endsWith('.*') && type.startsWith(pattern.slice(0, -1)))) {
        for (const fn of fns) { try { fn(evt); } catch (e) { console.error('subscriber failed', type, e.message); } }
      }
    }
    return evt;
  }
}

// Events that are evidence go to the ledger; progress ticks do not.
export const EVIDENCE = /^(scan\.completed|finding\.|fix\.|incident\.|project\.|ledger\.|auth\.login)/;
