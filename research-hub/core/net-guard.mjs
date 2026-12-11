// Rào mạng cho tiến trình chạy plugin. Node 22 chưa chặn được mạng bằng --permission, nên chặn ở mức thư viện:
// plugin không xin `net` thì không mở được kết nối; có `net` thì chỉ ra internet công khai, không vào
// máy này, mạng LAN hay Tailscale (Hub và các dịch vụ khác ở đó có thể không hỏi mật khẩu).
// Đây là rào phụ, không phải sandbox mạng thật của hệ điều hành: vẫn phải đọc mã plugin trước khi duyệt.
import net from 'node:net';
import dns from 'node:dns';
import dgram from 'node:dgram';

const PRIVATE = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE.addSubnet(a, n, 'ipv4');
// ::/96 (gồm ::1 và dạng IPv4 cũ), NAT64, 6to4 và Teredo đều có thể trỏ ngược về IPv4 nội bộ.
for (const [a, n] of [['::', 96], ['64:ff9b::', 96], ['2001::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(a, n, 'ipv6');
export function isPrivateIp(ip) {
  const addr = String(ip).split('%')[0];
  const v = net.isIP(addr);
  return !v || PRIVATE.check(addr, v === 6 ? 'ipv6' : 'ipv4');
}

const denied = (m) => Object.assign(new Error(m), { code: 'ERR_ACCESS_DENIED', status: 403 });
const lock = (o, k, value) => { if (o && k in o) Object.defineProperty(o, k, { value, writable: false, configurable: false }); };

/** Gọi MỘT lần, trước khi nạp mã plugin. allowNet: plugin đã được duyệt quyền `net`. */
export function guardNet(allowNet) {
  const no = () => { throw denied('Plugin không có quyền net'); };
  for (const k of ['listen', '_listen2']) lock(net.Server.prototype, k, no);
  lock(net, '_createServerHandle', no);
  for (const k of ['bind', 'connect', 'send']) lock(dgram.Socket.prototype, k, no);
  for (const k of ['binding', '_linkedBinding']) lock(process, k, no);
  if (!allowNet) {
    lock(net.Socket.prototype, 'connect', no);
    for (const o of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype, Object.getPrototypeOf(dns.Resolver.prototype), Object.getPrototypeOf(dns.promises.Resolver.prototype)]) {
      for (const k of Object.getOwnPropertyNames(o)) if (/^(lookup|resolve|reverse)/.test(k) && typeof o[k] === 'function') lock(o, k, no);
    }
    return;
  }
  const connect = net.Socket.prototype.connect, resolve = dns.lookup;
  const lookup = (host, opts, cb) => resolve(host, { ...opts, all: true }, (e, list) => {
    if (e) return cb(e);
    const bad = list.find((x) => isPrivateIp(x.address));
    if (bad) return cb(denied(`Plugin chỉ được ra internet, không vào mạng nội bộ (${host})`));
    return opts?.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
  lock(net.Socket.prototype, 'connect', function guarded(...args) {
    // Các dạng gọi: [options, cb] đã chuẩn hóa (net.connect, tls), connect(options), connect(port, host).
    const norm = Array.isArray(args[0]) ? args[0] : null;
    const raw = norm ? norm[0] : args[0] && typeof args[0] === 'object' ? args[0] : typeof args[0] === 'string' && !/^\d+$/.test(args[0]) ? { path: args[0] } : { port: args[0], host: typeof args[1] === 'string' ? args[1] : undefined };
    const o = { ...raw, lookup };
    o.host ||= 'localhost';
    if (o.path || o.fd != null || (net.isIP(o.host) && isPrivateIp(o.host))) throw denied(`Plugin chỉ được ra internet, không vào mạng nội bộ (${o.path || o.host})`);
    if (norm) { norm[0] = o; return connect.call(this, norm); }
    return connect.call(this, o, ...args.filter((a) => typeof a === 'function'));
  });
}
