export function failLimiter({ max = 5, lockMs = 15 * 60e3 } = {}) {
  const m = new Map(); // key -> { n, until, last }
  const pending = new Map();
  const get = (k) => { const x = m.get(k); if (x && x.until && Date.now() >= x.until) { m.delete(k); return null; } if (x && !x.until && Date.now() - x.last >= lockMs) { m.delete(k); return null; } return x; };
  return {
    reserve(key) {
      const failed = get(key), checking = pending.get(key) || 0;
      if (failed?.until > Date.now() || (failed?.n || 0) + checking >= max) return null;
      pending.set(key, checking + 1);
      return () => {
        const remaining = pending.get(key) - 1;
        if (remaining) pending.set(key, remaining); else pending.delete(key);
      };
    },
    locked: (...keys) => keys.some((k) => get(k)?.until > Date.now()),
    fail: (...keys) => { for (const k of keys) { const x = get(k) || { n: 0, until: 0, last: 0 }; x.n++; x.last = Date.now(); if (x.n >= max) x.until = Date.now() + lockMs; m.set(k, x); if (m.size > 10000) m.delete(m.keys().next().value); } },
    reset: (...keys) => { for (const k of keys) m.delete(k); },
  };
}

// Up to eight password hashes may run at once. A successful check returns its
// hourly slot, while a failed check counts for one hour from completion.
export function sharePasswordChecks() {
  const devices = failLimiter({ max: 8 });
  const failures = new Map(), pending = new Map();
  let busy = 0;
  function recent(token) {
    const cutoff = Date.now() - 3600000;
    const list = (failures.get(token) || []).filter(time => time > cutoff);
    if (list.length) failures.set(token, list);
    else failures.delete(token);
    return list;
  }
  return {
    prune() { for (const token of failures.keys()) recent(token); },
    reserve(ip, token) {
      const key = ip + '|' + token;
      const checking = pending.get(token) || 0;
      if (recent(token).length + checking >= 40 || devices.locked(key)) return { limited: true };
      if (busy >= 8) return { busy: true };
      const release = devices.reserve(key);
      if (!release) return { limited: true };
      pending.set(token, checking + 1);
      busy++;
      return { finish(ok) {
        release();
        busy--;
        const count = pending.get(token) - 1;
        if (count) pending.set(token, count); else pending.delete(token);
        if (ok) devices.reset(key);
        else { devices.fail(key); failures.set(token, [...recent(token), Date.now()]); }
      } };
    },
  };
}
