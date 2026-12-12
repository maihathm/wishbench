import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';
import { pluginManager, hashDir, validateManifest } from '../core/plugins.mjs';
import { createMarket, DEFAULT_MARKET, normalizeEntry } from '../core/market.mjs';
import { parseSkill } from '../core/skills.mjs';
import { registryEntries } from '../tools/registry.mjs';
import { validHost } from '../core/net-guard.mjs';
import { reviewFacts, inlineScripts } from '../core/plugin-review.mjs';
import { localizePlugin, pluginApiPath } from '../public/plugin-review.js';

async function setup(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-release-'));
  const root = path.join(temp, 'workspace');
  const pm = pluginManager({ root, registry: path.join(temp, 'approvals.json') });
  t.after(async () => { pm.stopAll(); await fs.rm(temp, { recursive: true, force: true, maxRetries: 4 }); });
  const dir = path.join(pm.PROPOSED, 'fixture');
  await fs.mkdir(dir, { recursive: true });
  return { temp, root, dir, pm };
}
const manifest = { id: 'fixture', name: 'Fixture', version: '1', permissions: [], ui: 'index.html' };
async function write(dir, m, code = '') {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify(m));
  if (m.ui) await fs.writeFile(path.join(dir, m.ui), '<p>Fixture</p>');
  if (m.server) await fs.writeFile(path.join(dir, m.server), code);
}
test('malformed permissions and missing entry files stay visible and cannot be approved', async t => {
  const {dir, pm} = await setup(t);
  await write(dir, {...manifest, permissions: {}});
  assert.ok((await pm.proposals())[0].problems.length);
  await write(dir, manifest);
  await fs.rename(path.join(dir, 'index.html'), path.join(dir, 'other.html'));
  assert.ok((await pm.check('fixture')).problems.length);
  await assert.rejects(pm.approve('fixture', {sha: await hashDir(dir)}), {status:400});
});
test('checker reads example notes and writes only to its disposable workspace', async t => {
  const {dir, root, temp, pm} = await setup(t);
  const target = path.join(temp, 'test-tmp'), alias = path.join(temp, 'temp-alias');
  await fs.mkdir(target);
  await fs.symlink(target, alias, 'junction');
  t.mock.method(os, 'tmpdir', () => alias);
  await fs.mkdir(path.join(root, 'notes'));
  await fs.writeFile(path.join(root, 'notes', 'owner.md'), 'original');
  await write(dir, {...manifest, server:'server.mjs', permissions:['write:notes']}, `export default {async test(ctx) {
    if (!await ctx.exists('notes/welcome.md') || await ctx.exists('notes/owner.md')) throw Error('wrong fixture');
    await ctx.write('notes/result.md', 'test'); return 'checked';
  }}`);
  assert.equal((await pm.check('fixture')).test.text, 'checked');
  assert.deepEqual(await fs.readdir(path.join(root, 'notes')), ['owner.md']);
});
test('worker loads reviewed bytes, including lazily imported helpers, and a deadline stops the worker', async t => {
  const {dir, pm} = await setup(t);
  await write(dir, {...manifest,server:'server.mjs'}, `export default {commands:{pid:()=>String(process.pid),dir:()=>process.cwd(),wait:()=>new Promise(r=>setTimeout(r,800)), later:async()=> (await import('./helper.mjs')).default}}`);
  await fs.writeFile(path.join(dir,'helper.mjs'), "export default 'reviewed'");
  await pm.approve('fixture',{sha:await hashDir(dir)});
  const run = (name,opts) => pm.rpc('fixture',{type:'command',name},opts);
  const pid = (await run('pid')).text;
  assert.equal((await run('later')).text,'reviewed');
  assert.equal((await run('wait',{timeoutMs:50})).status,504);
  assert.notEqual((await run('pid')).text,pid);
  const privateCopy = (await run('dir')).text;
  await fs.access(privateCopy);
  pm.stopAll();
  // Windows can keep the worker's cwd open until close triggers asynchronous cleanup.
  const deadline = Date.now() + 5000;
  while (true) {
    try { await fs.access(privateCopy); }
    catch (error) { assert.equal(error.code, 'ENOENT'); break; }
    assert.ok(Date.now() < deadline, 'worker directory survived shutdown');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
});
test('an in-flight command keeps its approved helper when its installed files are edited', async t => {
  const {dir, pm} = await setup(t);
  await write(dir, {...manifest, server:'server.mjs'}, `export default { commands: {
    async read(args, ctx) {
      await ctx.write('@data/started', 'yes');
      while (!await ctx.exists('@data/continue')) await new Promise(resolve => setTimeout(resolve, 10));
      return (await import('./helper.mjs')).default;
    }
  } }`);
  await fs.writeFile(path.join(dir, 'helper.mjs'), "export default 'version one'");
  await pm.approve('fixture', {sha:await hashDir(dir)});
  const data = path.join(pm.DIR, '_data', 'fixture');
  const command = pm.rpc('fixture', {type:'command', name:'read'});
  for (let i = 0; i < 500 && !await fs.access(path.join(data, 'started')).then(() => true, () => false); i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  await fs.access(path.join(data, 'started'));
  await fs.writeFile(path.join(pm.DIR, 'fixture', 'helper.mjs'), "export default 'version two'");
  await fs.writeFile(path.join(data, 'continue'), 'yes');
  assert.equal((await command).text, 'version one');
  assert.equal((await pm.get('fixture')).status, 'changed');
});
test('uninstall and restore preserve data and approval, restoring disabled', async t => {
  const {dir, root, pm} = await setup(t);
  await write(dir,manifest);await pm.approve('fixture',{sha:await hashDir(dir)});
  const data=path.join(root,'plugins/_data/fixture');
  await fs.mkdir(data,{recursive:true});await fs.writeFile(path.join(data,'saved'),'1');
  await pm.uninstall('fixture');
  assert.equal(pm.removed()[0].id,'fixture');await assert.rejects(pm.get('fixture'),{status:404});
  await pm.restore('fixture');assert.equal((await pm.get('fixture')).status,'disabled');
  assert.equal(await fs.readFile(path.join(data,'saved'),'utf8'),'1');assert.deepEqual(pm.removed(),[]);
});
test('review reports code facts, compatibility CSP, locale fallback and CRLF front matter', () => {
  const facts=reviewFacts([{path:'a.js',text:"const a=await import('./b.js'); fetch(a); new Function('a')"}, {path:'index.html',text:'<script>start()</script>'}],{ui:'index.html',server:'a.js'});
  assert.deepEqual(facts,{fetch:true,evaluate:true,dynamicImport:true,noTests:true,inline:true});
  assert.equal(inlineScripts('<script src="a.js"></script>'),false);
  assert.equal(pluginApiPath('fixture', '/items/a%2Fb?state=new'), '/api/plugins/fixture/x/items/a%2Fb?state=new');
  assert.equal(pluginApiPath('fixture', 'https://example.invalid/'), null);
  const m={...manifest,description:'fallback',i18n:{en:{name:'English'}}};
  assert.equal(localizePlugin(m,'en').description,'fallback');assert.equal(localizePlugin(m,'vi').name,'Fixture');
  assert.equal(parseSkill('---\r\nname: My skill\r\n---\r\nTest first').name,'My skill');
});
test('exact hostnames only, scopes require net', () => {
  assert.ok(validHost('export.arxiv.org'));
  for (const h of ['*.arxiv.org','127.0.0.1','https://arxiv.org','a.test:443','a.test/','']) assert.equal(validHost(h),false,h);
  assert.ok(validateManifest({...manifest,hosts:['export.arxiv.org']}).length);
  assert.deepEqual(validateManifest({...manifest,permissions:['net'],hosts:['export.arxiv.org']}),[]);
});
test('host guard rejects non-listed hosts before lookup', async t => {
  const {dir, pm}=await setup(t);
  await write(dir,{...manifest,server:'server.mjs',permissions:['net'],hosts:['example.invalid']},`import net from 'node:net'; export default {commands:{dial:()=>new Promise((ok,no)=>net.connect(443,'other.invalid',ok).on('error',no))}}`);
  await pm.approve('fixture',{sha:await hashDir(dir)});
  const r=await pm.rpc('fixture',{type:'command',name:'dial'});
  assert.equal(r.status,403); assert.match(r.error,/danh sách/);
});
test('scoped socket lookup accepts public answers and rejects mixed public/private answers offline', () => {
  // guardNet installs process-wide hooks. Replace the resolver and transport before installing it in a fresh process.
  const guard = new URL('../core/net-guard.mjs', import.meta.url).href;
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import net from 'node:net';
    import dns from 'node:dns';
    import { guardNet } from ${JSON.stringify(guard)};
    let answers = [{address:'1.1.1.1',family:4}];
    dns.lookup = (_host, opts, cb) => { assert.equal(opts.all, true); cb(null, answers); };
    net.Socket.prototype.connect = opts => new Promise((ok, no) => {
      opts.lookup(opts.host, {all:true}, (error, ips) => error ? no(error) : ok(ips));
    });
    guardNet(true, ['one.example']);
    assert.deepEqual(await dns.promises.lookup('ONE.example'), answers[0]);
    const socket = new net.Socket();
    assert.deepEqual(await socket.connect({port:443,host:'ONE.example'}), answers);
    answers = [...answers, {address:'10.0.0.5',family:4}];
    await assert.rejects(socket.connect({port:443,host:'one.example'}), {code:'ERR_ACCESS_DENIED'});
    await assert.rejects(dns.promises.lookup('one.example'), {code:'ERR_ACCESS_DENIED'});
  `]);
});
test('registry generator validates the specified commit rather than the working tree', async t => {
  const {temp, dir}=await setup(t);
  await write(dir,manifest);const sha=await hashDir(dir);
  const git=(...args)=>execFileSync('git',['-C',dir,...args],{env:{...process.env,HOME:temp,GIT_CONFIG_NOSYSTEM:'1'},stdio:['ignore','pipe','pipe']}).toString().trim();
  git('init','-q');git('add','.');git('-c','user.name=Test','-c','user.email=test@invalid','commit','-qm','fixture');
  const commit=git('rev-parse','HEAD');
  await fs.writeFile(path.join(dir,'plugin.json'),'{}');
  const [entry]=await registryEntries(dir,commit,'example/plugins');
  assert.deepEqual([entry.sha256,entry.commit,entry.permissions],[sha,commit,[]]);
  git('add','.');git('-c','user.name=Test','-c','user.email=test@invalid','commit','-qm','invalid');
  await assert.rejects(registryEntries(dir,'HEAD','example/plugins'),/plugin.json/);
});
function archive(files) {
  const blocks=[];
  for(const [name,content] of Object.entries(files)){
    const data=Buffer.from(content),header=Buffer.alloc(512);
    header.write('repo/'+name);header.write(data.length.toString(8).padStart(11,'0'),124);header.write('0',156);
    blocks.push(header,data,Buffer.alloc((512-data.length%512)%512));
  }
  return gzipSync(Buffer.concat([...blocks,Buffer.alloc(1024)]));
}
test('package checksum, provenance, update rejection and maintainer tier', async t => {
  const {temp,dir,pm}=await setup(t);
  let m=manifest;
  await write(dir,m);const sha=await hashDir(dir);await fs.rm(dir,{recursive:true});
  let e={...m,sha256:'0'.repeat(64),repo:'maihathm/wishbench-plugins',commit:'1'.repeat(40),tier:'maintainer'};
  let marketUrl=DEFAULT_MARKET;
  const prev=process.env.HUB_PLUGIN_MARKETS;
  t.after(()=>{if(prev===undefined) delete process.env.HUB_PLUGIN_MARKETS;else process.env.HUB_PLUGIN_MARKETS=prev;});
  process.env.HUB_PLUGIN_MARKETS=marketUrl;
  const market=createMarket({proposedDir:pm.PROPOSED,sourcesFile:path.join(temp,'source.json'),tarballBase:'https://codeload.github.com',fetchImpl:async url=>new Response(url===marketUrl?JSON.stringify({plugins:[e, {...e, name:'Duplicate'}]}):archive({'plugin.json':JSON.stringify(m),'index.html':'<p>Fixture</p>'}))});
  assert.deepEqual((await market.list()).plugins.map(item => item.name), [manifest.name]);
  const stage=()=>market.install({id:'fixture'});
  assert.equal(normalizeEntry({...e, sha256:[sha]}), null);
  const legacy = {repo:e.repo, market:marketUrl, path:''};
  await fs.writeFile(path.join(temp, 'source.json'), JSON.stringify({fixture:legacy}));
  await assert.rejects(stage(),/SHA-256/);await assert.rejects(fs.access(dir));
  e.sha256=sha;await market.list({fresh:true});await stage();
  assert.ok(market.legacyListing('fixture', legacy));
  await pm.reject('fixture');
  market.clearPending('fixture');
  assert.ok(market.legacyListing('fixture', legacy));
  await stage();
  const src=market.pendingSource('fixture',sha);assert.equal(src.tier,'maintainer');
  await pm.approve('fixture',{sha,source:src});market.clearPending('fixture', true);
  assert.equal(market.legacyListing('fixture', legacy), false);
  m={...m,version:'2'};e={...e,commit:'2'.repeat(40),sha256:undefined};
  marketUrl='http://localhost/market';process.env.HUB_PLUGIN_MARKETS=marketUrl;
  await market.list({fresh:true});await stage();
  const next=market.pendingSource('fixture',await hashDir(dir));assert.equal(next.tier,'community');
  assert.equal((await pm.get('fixture')).source.commit,'1'.repeat(40));
  await pm.reject('fixture');market.clearPending('fixture');
  assert.deepEqual((await pm.get('fixture')).source,src);
});

test('English plugin provenance distinguishes the publisher from marketplace review', async () => {
  const { pluginReviewUI } = await import('../public/plugin-review.js');
  const en = JSON.parse(await fs.readFile(new URL('../public/i18n/en.json', import.meta.url)));
  const review = pluginReviewUI(key => en[key], s => s);
  for (const [tier, publisher] of [['maintainer', 'Wishbench maintainers'], ['community', 'community']]) {
    const html = review.origin({ tier, repo: 'example/plugin', commit: 'a'.repeat(40) });
    assert.ok(html.includes('Publisher: ' + publisher));
    assert.match(html, /Marketplace does not review code/);
    assert.doesNotMatch(html, /Untrusted/);
  }
});

test('the plugin bridge releases completed timers and reports localized timeouts', async () => {
  const events = new Map(), timers = new Map(), requests = [];
  const parent = { postMessage: data => requests.push(data) }, window = {};
  const context = { window, parent, URLSearchParams, location: { search: '?lang=es&timeout=Sin+respuesta' },
    addEventListener: (name, fn) => events.set(name, fn),
    setTimeout(fn) { timers.set(requests.length, fn); return requests.length; },
    clearTimeout: key => timers.delete(key) };
  vm.runInNewContext(await fs.readFile(new URL('../public/plugin-bridge.js', import.meta.url), 'utf8'), context);
  const first = window.mynas.api('/list');
  events.get('message')({ source: parent, data: { id: requests.at(-1).id, mynasReply: true, ok: true, data: 'ok' } });
  assert.equal(await first, 'ok');
  assert.equal(timers.size, 0);
  const next = window.mynas.api('/items');
  timers.values().next().value();
  await assert.rejects(next, /Sin respuesta/);
});
