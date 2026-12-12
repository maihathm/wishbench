// Rào mạng cho tiến trình chạy plugin. Node 22 chưa chặn được mạng bằng --permission, nên chặn ở mức thư viện:
// plugin không xin `net` thì không mở được kết nối; có `net` thì chỉ ra internet công khai, không vào
// máy này, mạng LAN hay Tailscale (Hub và các dịch vụ khác ở đó có thể không hỏi mật khẩu).
// Đây là rào phụ, không phải sandbox mạng thật của hệ điều hành: vẫn phải đọc mã plugin trước khi duyệt.
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';
import dns from 'node:dns';
import dgram from 'node:dgram';

const PRIVATE = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE.addSubnet(a, n, 'ipv4');
// ::/96 (gồm ::1 và dạng IPv4 cũ), NAT64, 6to4 và Teredo đều có thể trỏ ngược về IPv4 nội bộ.
for (const [a, n] of [['::', 96], ['64:ff9b::', 96], ['2001::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(a, n, 'ipv6');
const ipVersion = net.isIP;
const split = Function.call.bind(String.prototype.split);
const blocked = PRIVATE.check.bind(PRIVATE);
export function isPrivateIp(ip) {
  if (typeof ip !== 'string') return true;
  const addr = split(ip, '%')[0];
  const v = ipVersion(addr);
  return !v || blocked(addr, v === 6 ? 'ipv6' : 'ipv4');
}

// URL preflight for the download command and the agent's read-URL hook.
export async function publicHttpUrl(value, lookup = dns.promises.lookup) {
  let url;
  try { url = new URL(value); } catch { throw new Error('URL không hợp lệ'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Chỉ hỗ trợ http(s)');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/(^|\.)(localhost|local|internal|ts\.net)\.?$/i.test(host)) throw new Error('Không được truy cập máy nội bộ');
  const addresses = net.isIP(host) ? [host] : (await lookup(host, { all: true })).map(entry => entry.address);
  if (!addresses.length || addresses.some(isPrivateIp)) throw new Error('Không được truy cập địa chỉ nội bộ');
  return url;
}

export function validHost(host) {
  if (typeof host !== 'string' || host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host)) return false;
  try { return new URL('https://' + host).hostname === host.toLowerCase(); } catch { return false; }
}
const denied = (m) => Object.assign(new Error(m), { code: 'ERR_ACCESS_DENIED', status: 403 });
const lock = (o, k, value) => { if (o && k in o) Object.defineProperty(o, k, { value, writable: false, configurable: false }); };

/** Gọi MỘT lần, trước khi nạp mã plugin. allowNet: plugin đã được duyệt quyền `net`. */
export function guardNet(allowNet, hosts = null) {
  const no = () => { throw denied('Plugin không có quyền net'); };
  for (const k of ['listen', '_listen2']) lock(net.Server.prototype, k, no);
  lock(net, '_createServerHandle', no);
  for (const k of ['bind', 'connect', 'send']) lock(dgram.Socket.prototype, k, no);
  for (const k of ['binding', '_linkedBinding']) lock(process, k, no);
  const resolve = dns.lookup;
  const allowed = hosts === null ? null : new Set(hosts.map(h => h.toLowerCase()));
  const matches = allowed?.has.bind(allowed);
  const lower = Function.call.bind(String.prototype.toLowerCase);
  const checkHost = (h) => { if (allowed && (typeof h !== 'string' || !matches(lower(h)))) throw denied('Tên miền ngoài danh sách đã duyệt'); };
  const lookup = (host, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (typeof opts === 'number') opts = { family: opts };
    checkHost(host);
    return resolve(host, { ...opts, all: true }, (e, list) => {
      if (e) return cb(e);
      if (!list.length) return cb(denied('Không có địa chỉ mạng'));
      for (let i = 0; i < list.length; i++) if (isPrivateIp(list[i].address)) return cb(denied(`Plugin chỉ được ra internet, không vào mạng nội bộ (${host})`));
      return opts?.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    });
  };
  const lookupPromise = (host, opts) => new Promise((ok, reject) => {
    lookup(host, opts, (e, address, family) => e ? reject(e) : ok(family ? { address, family } : address));
  });
  // Socket lookups and explicit lookups use the same policy. Custom DNS transports cannot enforce it.
  const rawDnsDenied = () => { throw denied('Plugin chỉ được phân giải tên qua lookup đã kiểm tra'); };
  for (const o of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype, Object.getPrototypeOf(dns.Resolver.prototype), Object.getPrototypeOf(dns.promises.Resolver.prototype)]) {
    for (const k of Object.getOwnPropertyNames(o)) {
      if (!/^(lookup|resolve|reverse|setServers)/.test(k) || typeof o[k] !== 'function') continue;
      lock(o, k, !allowNet ? no : k !== 'lookup' ? rawDnsDenied : o === dns.promises ? lookupPromise : lookup);
    }
  }
  if (!allowNet) { lock(net.Socket.prototype, 'connect', no); syncBuiltinESMExports(); return; }
  const connect = net.Socket.prototype.connect;
  lock(net.Socket.prototype, 'connect', function guarded(...args) {
    // Các dạng gọi: [options, cb] đã chuẩn hóa (net.connect, tls), connect(options), connect(port, host).
    const norm = Array.isArray(args[0]) ? args[0] : null;
    const raw = norm ? norm[0] : args[0] && typeof args[0] === 'object' ? args[0] : typeof args[0] === 'string' && !/^\d+$/.test(args[0]) ? { path: args[0] } : { port: args[0], host: typeof args[1] === 'string' ? args[1] : undefined };
    const o = { ...raw, lookup };
    o.host ||= 'localhost';
    checkHost(o.host);
    if (o.path || o.fd != null || (ipVersion(o.host) && isPrivateIp(o.host))) throw denied(`Plugin chỉ được ra internet, không vào mạng nội bộ (${o.path || o.host})`);
    if (norm) { norm[0] = o; return connect.call(this, norm); }
    return connect.call(this, o, ...args.filter((a) => typeof a === 'function'));
  });
  syncBuiltinESMExports();
}
