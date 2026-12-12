export function showCliNotice(msgs, text, __) {
  let box = msgs.querySelector('.cli-notices');
  if (!box) {
    box = document.createElement('details');
    box.className = 'cli-notices small muted';
    const summary = document.createElement('summary');
    summary.textContent = __("Thông báo CLI của agent");
    box.append(summary);
    msgs.append(box);
  }
  if ([...box.querySelectorAll('div')].some(line => line.textContent === text)) return;
  const line = document.createElement('div');
  line.textContent = text;
  box.append(line);
}
