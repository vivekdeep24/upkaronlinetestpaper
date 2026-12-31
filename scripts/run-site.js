// Used by start-site.cmd, start-hidden.vbs and stop-site.cmd.
// Runs server.js, writes its output to site.log and starts it again if it stops. With --stop it ends the running site.
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..');
process.chdir(root);
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const port = Number(process.env.PORT) || 3000, url = `http://localhost:${port}`;
const MAX_QUICK = 5, QUICK_MS = 60_000, WAIT_MS = Number(process.env.RESTART_WAIT_MS) || 5000;

const hidden = process.env.SITE_BACKGROUND === '1'; // started at sign-in: no browser, and it never gives up
const stopFile = path.join(root, 'site.stop');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

const log = path.join(root, 'site.log');
if (fs.existsSync(log) && fs.statSync(log).size > 5e6) fs.renameSync(log, path.join(root, 'site.old.log'));
const write = (text) => { process.stdout.write(text); try { fs.appendFileSync(log, text); } catch { /* the window still shows it */ } };
const say = (text) => write(`[${new Date().toLocaleString('en-IN')}] ${text}\n`);
const openBrowser = () => { if (!process.env.NO_BROWSER && !hidden) spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' }); };

// 'free', 'ours' or 'other'. Our site serves the same icon file that is in this folder.
const probe = () => new Promise((done) => {
  const req = http.get(`${url}/static/icon.svg`, { timeout: 5000 }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; }).on('end', () => done(body === fs.readFileSync('public/icon.svg', 'utf8') ? 'ours' : 'other')).on('error', () => done('other'));
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', (e) => done(e.code === 'ECONNREFUSED' ? 'free' : 'other'));
});

let quick = 0, opened = false, ending = false, server = null;
function finish() { say('The site was stopped with stop-site.cmd.'); process.exit(0); }
function run() {
  if (ending) return;
  const began = Date.now(); let output = '';
  const child = spawn(process.execPath, ['server.js'], { stdio: ['ignore', 'pipe', 'pipe'] });
  server = child;
  const take = (d) => {
    const text = d.toString(); write(text); output = (output + text).slice(-20000);
    if (!opened && output.includes('Test series running')) { opened = true; openBrowser(); }
  };
  child.stdout.on('data', take); child.stderr.on('data', take);
  child.on('error', (e) => say(`Could not start the site: ${e.message}`));
  child.on('close', (code) => {
    server = null;
    if (ending) return finish();
    say(`The site stopped (code ${code}).`);
    if (/ECONNREFUSED[^\n]*27017|MongooseServerSelectionError|MongoServerSelectionError/.test(output)) say('The database is not answering. MongoDB is probably stopped. Open PowerShell as administrator and run:  net start MongoDB');
    quick = Date.now() - began < QUICK_MS ? quick + 1 : 1;
    const again = hidden && quick >= MAX_QUICK ? 60_000 : WAIT_MS;
    if (quick >= MAX_QUICK && !hidden) { say(`It stopped ${quick} times in a row, so I am not trying again. The details are above and in site.log.`); process.exit(1); }
    say(`Starting it again in ${again / 1000} seconds.`);
    setTimeout(run, again);
  });
}

async function stop() {
  // The running copy of this script sees the file, removes it and ends the site.
  fs.writeFileSync(stopFile, '');
  for (let i = 0; i < 30; i++) {
    await wait(500);
    const seen = !fs.existsSync(stopFile), free = (await probe()) === 'free';
    if (seen && free) { say('The site is stopped. Double-click start-site.cmd to start it again.'); return; }
    if (!seen && free && i >= 7) { fs.rmSync(stopFile, { force: true }); say('The site is not running.'); return; }
  }
  fs.rmSync(stopFile, { force: true });
  say('The site did not stop. If it runs in a black window, close that window.');
  process.exitCode = 1;
}

(async () => {
  if (process.argv.includes('--stop')) return stop();
  const state = await probe();
  if (state === 'ours') { say(`The site is already running at ${url}. You can close this window.`); openBrowser(); return; }
  if (state === 'other') { say(`Another program is using port ${port}, so the site cannot start. Nothing was changed.`); process.exit(1); }
  say(`Starting the site at ${url}. ${hidden ? 'It runs in the background. Use stop-site.cmd to stop it.' : 'Keep this window open.'}`);
  fs.rmSync(stopFile, { force: true });
  setInterval(() => {
    if (ending || !fs.existsSync(stopFile)) return;
    ending = true; fs.rmSync(stopFile, { force: true });
    if (server) server.kill(); else finish();
  }, 1000);
  run();
})();
