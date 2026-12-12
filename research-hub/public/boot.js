// Áp tùy chọn giao diện TRƯỚC khi trang vẽ lần đầu (tránh nháy sáng/tối): đọc bản lưu gần nhất trong localStorage.
// Chạy đồng bộ trong <head> (CSP chỉ cho script cùng origin, nên không để inline). app.js gọi lại hubApplyPrefs khi lấy được bản từ server.
(function () {
  var root = document.documentElement;
  var KEY = 'hub-prefs';
  function lum(hex) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function set(name, v) { if (v == null) root.removeAttribute(name); else root.setAttribute(name, v); }
  // opts.noImage: màn hình đăng nhập (ảnh nền cần phiên, chưa tải được).
  window.hubApplyPrefs = function (p, opts) {
    p = p || {};
    opts = opts || {};
    set('data-theme', p.theme === 'light' || p.theme === 'dark' ? p.theme : null);
    set('data-density', p.density === 'compact' ? 'compact' : null);
    var a = String(p.accent || 'blue');
    if (/^#[0-9a-f]{6}$/i.test(a)) {
      set('data-accent', 'custom');
      root.style.setProperty('--accent-custom', a);
      // Chữ trên nền màu nhấn: đen hoặc trắng, chọn bên có tương phản cao hơn.
      var L = lum(a);
      root.style.setProperty('--ink-light', L <= 0.145 ? a : '#375787');
      root.style.setProperty('--ink-dark', L >= 0.30 ? a : '#b2caff');
      root.style.setProperty('--on-accent-custom', (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? '#ffffff' : '#000000');
    } else {
      set('data-accent', a === 'blue' ? null : a);
      root.style.removeProperty('--accent-custom');
      root.style.removeProperty('--on-accent-custom');
    }
    var bg = p.bg || {};
    var kind = bg.kind === 'image' && bg.image && !opts.noImage ? 'image' : bg.kind === 'preset' ? 'preset' : null;
    set('data-bg', kind);
    set('data-bg-preset', kind === 'preset' ? String(bg.preset || 'aurora').replace(/[^a-z]/g, '') : null);
    if (kind === 'image') root.style.setProperty('--bg-img', 'url("/api/prefs/background?v=' + encodeURIComponent(String(bg.image.v || '1')) + '")');
    else root.style.removeProperty('--bg-img');
    if (kind) {
      root.style.setProperty('--bg-dim', String(Math.min(90, Math.max(20, Number(bg.dim) || 50)) / 100));
      root.style.setProperty('--bg-blur', Math.min(30, Math.max(0, Number(bg.blur) || 0)) + 'px');
    } else { root.style.removeProperty('--bg-dim'); root.style.removeProperty('--bg-blur'); }
  };
  window.hubSavePrefsCache = function (p) { try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch (e) {} };
  try { var saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) window.hubApplyPrefs(saved); } catch (e) {}
})();
