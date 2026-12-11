const vi = mynas.lang === 'vi';
document.querySelector('#title').textContent = vi ? 'Plugin mới' : 'New plugin';
const button = document.querySelector('#b');
button.textContent = vi ? 'Gọi server' : 'Call server';
button.onclick = async () => {
  const output = document.querySelector('#o');
  try { output.textContent = JSON.stringify(await mynas.api('/hello'), null, 2); }
  catch (err) { output.textContent = err.message; }
};
