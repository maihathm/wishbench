// Keep a control's place when a list or board replaces its rows.
export function rememberFocus(container, attributes) {
  const active = document.activeElement;
  if (!container.contains(active)) return () => {};
  const key = attributes.find(name => active.hasAttribute(name));
  const selector = key && `[${key}="${CSS.escape(active.getAttribute(key))}"]`;
  return () => {
    if (selector && document.activeElement === document.body) {
      container.querySelector(selector)?.focus({ preventScroll: true });
    }
  };
}

export function announceResults(region, count, __) {
  const message = __("{0} kết quả", [count]);
  if (region.textContent !== message) region.textContent = message;
}

export function focusMenu(menu, opener) {
  menu.querySelectorAll('button').forEach(button => button.setAttribute('role', 'menuitem'));
  menu.onkeydown = event => {
    if (event.key === 'Escape') { event.preventDefault(); opener.focus(); return; }
    const buttons = [...menu.children], i = buttons.indexOf(document.activeElement);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next !== undefined) { event.preventDefault(); buttons[(next + buttons.length) % buttons.length].focus(); }
  };
  menu.onfocusout = event => {
    if (!menu.contains(event.relatedTarget)) {
      menu.remove();
      if (opener.hasAttribute('aria-expanded')) opener.setAttribute('aria-expanded', 'false');
    }
  };
  menu.firstElementChild.focus();
}

export const scrollBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
