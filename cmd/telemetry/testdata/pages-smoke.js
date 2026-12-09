// Renders the dashboard, the error page and the scripts page against API
// fixtures and checks what they show. Run from cmd/telemetry:
// node testdata/pages-smoke.js <fixtures dir> [<fixtures dir without the admin token>]
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const pub = path.join(__dirname, '..', 'public');
let fixtures = process.argv[2];
const anonymousFixtures = process.argv[3];
if (!fixtures) {
  console.error('usage: node testdata/pages-smoke.js <fixtures dir> [<anonymous fixtures dir>]');
  process.exit(2);
}
const fixture = (n, dir) => JSON.parse(fs.readFileSync(path.join(dir || fixtures, n), 'utf8'));
// Requests carrying the trace password are answered from the fixtures with traces.
const tracedFixtures = fixtures;
const PASSWORD = 'tr4ces';

let failures = 0;
const fail = (msg) => { console.error('  ' + msg); failures++; };
const expect = (cond, msg) => { if (!cond) fail(msg); };

// Answers like the API: /api/records honours the run filters the pages send.
function api(url, dir) {
  const u = new URL(url, 'http://localhost');
  const q = u.searchParams;
  switch (u.pathname) {
    case '/api/dashboard': return fixture('dashboard.json', dir);
    case '/api/errors': return fixture('errors.json', dir);
    case '/api/causes': return fixture('causes.json', dir);
    case '/api/app-errors': return fixture('app-errors.json', dir);
    case '/api/repo-slugs': return fixture('repo-slugs.json', dir);
    case '/api/scripts': return fixture('scripts.json', dir);
    case '/api/script-detail': return q.get('app') === 'immich' ? fixture('script-detail.json', dir) : null;
    case '/api/exit-codes': return {};
    case '/api/script-resources': return q.get('app') === 'immich' ? { methods: [{ type: 'default', os: 'debian', version: '13', cpu: 4, ram: 8192, hdd: 20 }] } : { methods: [] };
    case '/api/records': {
      let recs = fixture('records.json', dir).records.filter((r) =>
        (!q.get('status') || r.status === q.get('status')) &&
        (!q.get('cause') || r.cause === q.get('cause')) &&
        (!q.get('app') || r.nsapp === q.get('app')) &&
        (!q.get('execution_id') || r.execution_id === q.get('execution_id')) &&
        (!q.get('exit_code') || String(r.exit_code || 0) === q.get('exit_code')) &&
        (!q.get('search') || r.nsapp.includes(q.get('search'))));
      const limit = Number(q.get('limit') || 50), page = Number(q.get('page') || 1);
      const total = recs.length;
      recs = recs.slice((page - 1) * limit, page * limit);
      return { records: recs, page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) };
    }
  }
  return null;
}

function page(template, scripts, search, session) {
  const html = fs.readFileSync(path.join(pub, 'templates', template), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const elements = {};
  const listeners = {};
  const missing = new Set();
  const element = (id) => {
    const el = {
      id, innerHTML: '', textContent: '', value: '', hidden: false, disabled: false, checked: false, open: false,
      href: '', attrs: {}, handlers: {},
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'open') this.open = true; },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; if (k === 'open') this.open = false; },
      addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
      showModal() { this.open = true; },
      close() { this.open = false; },
      focus() {}, select() {}, remove() {}, click() {},
      querySelectorAll() { return []; },
    };
    return el;
  };
  const downloads = [];
  const clipboard = [];
  const posts = [];
  const document = {
    documentElement: element('html'),
    body: { appendChild() {} },
    getElementById(id) {
      if (!ids.has(id)) { missing.add(id); }
      return (elements[id] ||= element(id));
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    createElement(tag) {
      const el = element(tag);
      if (tag === 'a') el.click = function () { downloads.push({ name: this.download, href: this.href }); };
      return el;
    },
    execCommand() { return true; },
  };
  const blobs = {};
  const ctx = {
    document, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    URLSearchParams, URL: Object.assign(function (u, b) { return new URL(u, b); }, {
      createObjectURL(b) { const k = 'blob:' + Object.keys(blobs).length; blobs[k] = b; return k; }, revokeObjectURL() {},
    }),
    Blob, Promise, JSON, Date, Math, Number, String, Array, Object, Set, Error, RegExp, isNaN,
    location: { pathname: template === 'dashboard.html' ? '/' : '/' + template.replace('.html', ''), search: search || '', origin: 'http://localhost', href: 'http://localhost/' },
    history: { replaceState(_s, _t, url) { ctx.location.search = url.includes('?') ? url.slice(url.indexOf('?')) : ''; } },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: {
      getItem: (k) => (session && session[k]) || null,
      setItem(k, v) { if (session) session[k] = v; },
      removeItem(k) { if (session) delete session[k]; },
    },
    navigator: { clipboard: { writeText(t) { clipboard.push(t); return Promise.resolve(); } } },
    isSecureContext: true,
    __NO_AUTOSTART__: true,
    fetch: async (url, opts) => {
      const auth = opts && opts.headers && opts.headers.Authorization;
      if (auth && auth !== 'Bearer ' + PASSWORD) return { ok: false, status: 403, text: async () => 'forbidden', json: async () => ({}) };
      if (opts && opts.method === 'POST') {
        posts.push({ url, auth, body: JSON.parse(opts.body) });
        const res = { success: true, issue_url: 'https://github.com/o/r/issues/9' };
        return { ok: true, status: 200, text: async () => JSON.stringify(res), json: async () => res };
      }
      const body = api(url, auth ? tracedFixtures : fixtures);
      if (!body) return { ok: false, status: 404, text: async () => 'no fixture for ' + url, json: async () => ({}) };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => JSON.parse(JSON.stringify(body)) };
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) {
    vm.runInContext(fs.readFileSync(path.join(pub, 'static', 'js', s), 'utf8'), ctx, { filename: s });
  }
  const click = (target) => listeners.click.forEach((fn) => fn({ target, preventDefault() {} }));
  const submit = (target) => listeners.submit.forEach((fn) => fn({ target, preventDefault() {} }));
  // A fake event target whose closest() answers for one selector.
  const target = (selector, attrs) => ({
    tagName: 'BUTTON',
    closest(sel) { return sel === selector ? { getAttribute: (k) => (k in attrs ? attrs[k] : null), closest: () => null } : null; },
  });
  // Ids the scripts render themselves are fine once some markup carries them.
  const unknown = () => [...missing].filter((id) => !Object.values(elements).some((e) => String(e.innerHTML).includes('id="' + id + '"')));
  return { ctx, el: (id) => document.getElementById(id), missing: unknown, click, submit, target, downloads, blobs, clipboard, posts };
}

const tick = () => new Promise((r) => setTimeout(r, 20));

async function dashboard() {
  const p = page('dashboard.html', ['runs.js', 'dashboard.js']);
  p.ctx.Dashboard.state.limit = 100;
  await p.ctx.Dashboard.init();
  const cards = p.el('cards').innerHTML;
  for (const s of ['Runs', 'Success rate', 'Failed', 'Aborted', 'cancelled or declined', 'No result', 'Most popular', 'still running']) {
    expect(cards.includes(s), 'cards lack ' + JSON.stringify(s));
  }
  expect(!cards.includes('Ctrl+C'), 'aborted is not only Ctrl+C');
  expect(cards.includes('data-drill="failed"') && cards.includes('data-drill="aborted"'), 'the failed and aborted cards do not open their runs');
  expect(p.el('topApps').innerHTML.includes('docker'), 'top applications lack docker');
  expect(p.el('breakdown').innerHTML.includes('Platform') && p.el('breakdown').innerHTML.includes('Proxmox VE'), 'breakdown lacks platforms');
  expect(p.el('breakdown').innerHTML.includes('data-bdim="os"'), 'breakdown rates do not open their failed runs');
  expect(p.el('timelineSection').hidden || p.el('timeline').innerHTML.includes('<svg'), 'the runs over time section shows without a chart');

  const log = p.el('logBody').innerHTML;
  const recs = p.ctx.Dashboard.records();
  const running = recs.findIndex((r) => r.execution_id === 'dock-run');
  expect(running >= 0, 'the running docker run is missing from the log');
  const rowOf = (i) => log.split('<tr ').find((r) => r.includes('data-run="' + i + '"')) || '';
  const runRow = rowOf(running);
  expect(runRow.includes('In progress') && runRow.includes('configuring'), 'in-progress row lacks its stage: ' + runRow.slice(0, 200));
  expect(runRow.includes('debian 13') && runRow.includes('2 cores'), 'in-progress row lacks merged metadata');
  expect(log.includes('chip-noresult') && log.includes('No result'), 'log lacks a no result chip');
  expect(log.includes('Stopped reporting after configuring'), 'no result row lacks its last stage');
  expect(log.includes('E: Unable to locate package docker-compose-plugin'), 'failed row lacks its cause line');
  expect(log.includes('E: Unable to locate package libvips-dev'), 'old-format row lacks the derived message');
  expect(!log.includes('exit_code='), 'a raw exit_code header reached the log');
  expect(p.el('logInfo').textContent.includes('runs'), 'pagination info is empty');

  const failed = recs.findIndex((r) => r.execution_id === 'immich-0');
  p.click(p.target('[data-run]', { 'data-run': String(failed) }));
  const dlg = p.el('recordBody').innerHTML;
  expect(p.el('recordDialog').open, 'the record dialog did not open');
  for (const s of ['Timeline', 'Time in stage', 'Configuring', 'What went wrong', 'npm ERR! code ENOSPC', 'Building Immich', 'Container',
    'setup_nodejs', '$STD npm ci', 'at line 132', '239: ', 'Copy trace', 'Copy as Markdown', 'Kernel', 'Execution ID', 'Random ID', 'Payload version']) {
    expect(dlg.includes(s), 'record dialog lacks ' + JSON.stringify(s));
  }
  expect(/<pre>[^<]*\nnpm ERR! syscall write/.test(dlg), 'the trace lost its line breaks');
  p.click(p.target('[data-copy]', { 'data-copy': 'markdown' }));
  await tick();
  const md = p.clipboard.pop() || '';
  for (const s of ['### immich: npm ERR! code ENOSPC', '| Field | Value |', '| Command | `$STD npm ci` (line 132) |', '```text', 'npm ERR! errno -28']) {
    expect(md.includes(s), 'run Markdown lacks ' + JSON.stringify(s));
  }

  const silent = recs.findIndex((r) => r.status === 'unknown');
  p.click(p.target('[data-run]', { 'data-run': String(silent) }));
  expect(p.el('recordBody').innerHTML.includes('No final status was received; the run stopped reporting after configuring at'),
    'the no result dialog does not explain itself');
  expect(p.el('recordBody').innerHTML.includes('tl-silent'), 'the no result timeline does not mark the silent stage');
  p.el('recordDialog').close();

  // Error analysis: the app with the highest graded failure rate leads and is open.
  const apps = p.el('triageList').innerHTML;
  expect(apps.includes('immich') && apps.includes('Failing') && apps.includes('npm ERR! code ENOSPC'), 'the app list lacks immich failing now with its top cause');
  expect(apps.indexOf('data-id="immich"') < apps.indexOf('data-id="docker"'), 'the app list is not ranked by failure rate');
  let pane = p.el('triagePane').innerHTML;
  for (const s of ['immich', 'Failure rate', 'Failed setups', 'finished runs', 'Common denominators', 'during configuring', 'npm ERR! code ENOSPC',
    '$STD apt-get install -y libvips-dev', 'Intel N100', 'Host setups', '/error-analysis?', 'Open run', '<span>Setup</span>', 'Under-provisioned',
    'with less than the script asks for (4 cores, 8 GB RAM, 20 GB disk)', 'the script asks for 4 cores, 8 GB RAM, 20 GB disk']) {
    expect(pane.includes(s), 'the app pane lacks ' + JSON.stringify(s));
  }
  p.click(p.target('[data-ppick]', { 'data-ppick': '0' }));
  expect(p.el('triagePane').innerHTML.includes('Failed runs <span class="count">3</span>'), 'selecting a cause does not filter the runs of the app');
  p.click(p.target('[data-prun]', { 'data-prun': '0' }));
  expect(p.el('recordDialog').open && p.el('recordBody').innerHTML.includes('What went wrong'), 'a run of the app pane does not open the record dialog');
  p.el('recordDialog').close();

  p.click(p.target('[data-tab]', { 'data-tab': 'causes' }));
  await tick();
  expect(p.el('triageList').innerHTML.includes('npm ERR! code ENOSPC'), 'the cause list lacks the npm cause');
  expect(p.ctx.location.search.includes('open=cause'), 'the open cause does not reach the URL');
  pane = p.el('triagePane').innerHTML;
  for (const s of ['Filter the page to this cause', '/error-analysis?', 'cause=', 'immich', 'Copy as Markdown', 'Last 24 h']) {
    expect(pane.includes(s), 'the cause pane lacks ' + JSON.stringify(s));
  }

  const matrix = p.el('matrix').innerHTML;
  for (const s of ['immich', 'docker', 'npm ERR! code ENOSPC', 'data-cell="0"', 'data-scope-cause', 'All apps']) {
    expect(matrix.includes(s), 'the failure matrix lacks ' + JSON.stringify(s));
  }
  p.click(p.target('[data-cell]', { 'data-cell': '0' }));
  await tick();
  let drill = p.el('drillBody').innerHTML;
  expect(p.el('drillDialog').open, 'a matrix cell does not open its runs');
  for (const s of ['immich: npm ERR! code ENOSPC', '3 runs', 'Group by', 'Intel N100']) {
    expect(drill.includes(s), 'the matrix drill-down lacks ' + JSON.stringify(s));
  }
  p.click(p.target('[data-drun]', { 'data-drun': '0' }));
  expect(p.el('recordDialog').open && p.el('recordBody').innerHTML.includes('What went wrong'), 'a drill-down run does not open the record dialog');
  p.el('recordDialog').close();

  p.click(p.target('[data-drill]', { 'data-drill': 'aborted' }));
  await tick();
  drill = p.el('drillBody').innerHTML;
  for (const s of ['Aborted runs', '1 run', 'nginxproxymanager', 'Exit 130', 'do not count as failures']) {
    expect(drill.includes(s), 'the aborted drill-down lacks ' + JSON.stringify(s));
  }

  p.click(p.target('[data-scope-app]', { 'data-scope-app': 'immich' }));
  await tick();
  expect(p.ctx.location.search.includes('app=immich'), 'the page scope does not reach the URL');
  expect(p.el('scopeRow').hidden === false && p.el('scopeChips').innerHTML.includes('immich'), 'the page scope shows no chip');
  expect(p.el('logBody').innerHTML.includes('immich') && !p.el('logBody').innerHTML.includes('jellyfin'), 'the log does not follow the page scope');
  p.click(p.target('[data-unscope]', { 'data-unscope': 'app' }));
  await tick();
  expect(p.el('scopeRow').hidden === true && p.el('logBody').innerHTML.includes('jellyfin'), 'removing the chip does not clear the page scope');
  return p.missing();
}

async function errorPage() {
  const p = page('error-analysis.html', ['runs.js', 'error-analysis.js']);
  await p.ctx.ErrorPage.init();
  const sum = p.el('summary').innerHTML;
  for (const s of ['Failed runs', 'Failure rate', 'No result', 'Still running', 'Apps failing']) {
    expect(sum.includes(s), 'summary lacks ' + JSON.stringify(s));
  }
  expect(!p.el('stuckBanner').hidden && p.el('stuckBanner').innerHTML.includes('still running'), 'the stuck banner does not split running runs');
  const causes = p.el('causesBody').innerHTML;
  expect(causes.includes('npm ERR! code ENOSPC'), 'causes lack the npm cause');
  expect(causes.includes('$STD apt-get install -y libvips-dev') && causes.includes('Example: E: Unable to locate package libvips-dev'),
    'the old-format cause lacks its command or example message');
  expect(!causes.includes('exit_code='), 'a raw exit_code header reached the cause table');
  expect(p.el('appsBody').innerHTML.includes('Failing now'), 'apps lack failing now');
  expect(p.el('exitBody').innerHTML.includes('239'), 'exit codes lack 239');
  expect(p.el('failChart').innerHTML.includes('<svg'), 'no failures chart');
  expect(p.el('apiLink').href.startsWith('/api/errors?'), 'the API link is missing');

  const data = p.ctx.ErrorPage.data();
  const idx = data.causes.findIndex((c) => c.key === 'npm ERR! code ENOSPC');
  p.click(p.target('[data-open]', { 'data-open': 'cause', 'data-idx': String(idx) }));
  await tick();
  expect(p.ctx.location.search.includes('cause='), 'opening a cause does not reach the URL');
  const drill = p.el('drillBox').innerHTML;
  expect(drill.includes('Failed runs with this cause') && drill.includes('3 runs'), 'the cause drill-down lacks its runs: ' + drill.slice(0, 200));
  expect(drill.includes('Intel N100') && drill.includes('Copy as Markdown'), 'the drill-down lacks setups or the Markdown action');
  const md = p.ctx.ErrorPage.drillMarkdown();
  for (const s of ['## npm ERR! code ENOSPC', 'Distinct setups: 3', 'All runs: http://localhost/api/records?', '### immich:']) {
    expect(md.includes(s), 'cause Markdown lacks ' + JSON.stringify(s));
  }
  p.click(p.target('[data-drun]', { 'data-drun': '0' }));
  expect(p.el('recordDialog').open && p.el('recordBody').innerHTML.includes('What went wrong'), 'a drill-down run does not open the record dialog');

  // Without a trace password in the tab the issue form asks for the admin password and sends it.
  p.click(p.target('[data-drill]', { 'data-drill': 'issue' }));
  expect(p.el('issueDialog').open && p.el('issueAuth').hidden === false && p.el('issuePassword').required === true,
    'the issue form does not ask for the admin password');
  expect(p.el('issueTitle').value === '[Telemetry] immich: npm ERR! code ENOSPC' && p.el('issueBody').value.includes('## npm ERR! code ENOSPC'),
    'the issue form is not filled from the open cause: ' + p.el('issueTitle').value);
  p.el('issuePassword').value = 'adm1n';
  p.submit(p.target('#issueForm', {}));
  await tick();
  expect(p.posts.length === 1 && p.posts[0].body.password === 'adm1n' && !p.posts[0].auth, 'the admin password is not sent with the issue');

  const out = await p.ctx.ErrorPage.exportView();
  expect(out && out.causes.length && out.causes[0].example_runs && out.causes[0].example_runs[0].error, 'the export lacks example runs with traces');
  expect(p.downloads.length === 1 && /^telemetry-errors-\d+d-/.test(p.downloads[0].name), 'the export did not download');

  const linked = page('error-analysis.html', ['runs.js', 'error-analysis.js'], '?days=1&app=immich');
  await linked.ctx.ErrorPage.init();
  await tick();
  expect(linked.el('drillBox').innerHTML.includes('Failed runs of immich'), 'a linked app does not open its drill-down');
  return new Set([...p.missing(), ...linked.missing()]);
}

async function scriptsPage() {
  const p = page('script-analysis.html', ['runs.js', 'script-analysis.js']);
  await p.ctx.ScriptsPage.init();
  const cards = p.el('cards').innerHTML;
  for (const s of ['Scripts', 'Runs', 'Failure rate', 'Failing now']) {
    expect(cards.includes(s), 'scripts cards lack ' + JSON.stringify(s));
  }
  const body = p.el('scriptsBody').innerHTML;
  expect(body.includes('docker') && body.includes('immich'), 'the scripts table lacks docker or immich');
  expect(body.includes('outcome-bar') && body.includes('chip-failed'), 'the scripts table lacks outcome bars or the failing chip');
  expect(body.includes('npm ERR! code ENOSPC'), 'the immich row lacks its last failure cause');
  expect(p.el('scriptsInfo').textContent.startsWith('Showing'), 'the table footer is empty');
  expect(p.el('apiLink').href.startsWith('/api/scripts?'), 'the JSON link is missing');

  p.click(p.target('.th-sort[data-ssort]', { 'data-ssort': 'failure_rate' }));
  expect(p.ctx.location.search.includes('sort=-failure_rate'), 'sorting does not reach the URL');
  const first = p.ctx.ScriptsPage.rows()[0];
  expect(first && first.failure_rate === Math.max(...p.ctx.ScriptsPage.data().top_scripts.map((s) => s.failure_rate)),
    'sorting by failure rate does not put the highest rate first');

  const idx = p.ctx.ScriptsPage.rows().findIndex((s) => s.app === 'immich');
  p.click(p.target('[data-script]', { 'data-script': String(idx) }));
  await tick();
  expect(p.el('scriptDialog').open, 'the script dialog did not open');
  expect(p.ctx.location.search.includes('app=immich'), 'the open script does not reach the URL');
  const dlg = p.el('scriptBody').innerHTML;
  for (const s of ['immich', 'Failing', 'Success rate', 'Failed setups', 'What fails', 'npm ERR! code ENOSPC', 'Recent runs',
    'Runs per hour', '<svg', 'Platform', 'Copy as Markdown', '/error-analysis?', 'cause=']) {
    expect(dlg.includes(s), 'script dialog lacks ' + JSON.stringify(s));
  }
  expect(!dlg.includes('exit_code='), 'a raw exit_code header reached the script dialog');
  const md = p.ctx.ScriptsPage.detailMarkdown();
  for (const s of ['## immich (LXC), today', 'Failing now: yes', '### Causes', '| npm ERR! code ENOSPC |', '### Recent runs', 'Data: http://localhost/api/script-detail?']) {
    expect(md.includes(s), 'script Markdown lacks ' + JSON.stringify(s));
  }
  const failedRun = p.ctx.ScriptsPage.detail().recent.findIndex((r) => r.status === 'failed');
  p.click(p.target('[data-srun]', { 'data-srun': String(failedRun) }));
  expect(p.el('recordDialog').open && p.el('recordBody').innerHTML.includes('What went wrong'), 'a recent run does not open the record dialog');

  const linked = page('script-analysis.html', ['runs.js', 'script-analysis.js'], '?days=1&app=immich');
  await linked.ctx.ScriptsPage.init();
  await tick();
  expect(linked.el('scriptDialog').open && linked.el('scriptBody').innerHTML.includes('What fails'), 'a linked script does not open its dialog');
  return new Set([...p.missing(), ...linked.missing()]);
}

async function anonymous() {
  fixtures = anonymousFixtures;
  const leaked = (html) => ['npm ERR!', '$STD', 'Building Immich', 'Unable to locate package'].filter((s) => html.includes(s));

  const d = page('dashboard.html', ['runs.js', 'dashboard.js']);
  d.ctx.Dashboard.state.limit = 100;
  await d.ctx.Dashboard.init();
  const anonPane = d.el('triagePane').innerHTML;
  expect(anonPane.includes('Exit 239') && anonPane.includes('maintainers only'), 'the anonymous app pane lacks the exit code or does not say the trace is withheld');
  const anonMatrix = d.el('matrix').innerHTML;
  expect(anonMatrix.includes('239'), 'the anonymous failure matrix lacks the exit code');
  d.click(d.target('[data-tab]', { 'data-tab': 'causes' }));
  await tick();
  expect(d.el('triageList').innerHTML.includes('Exit 239'), 'anonymous causes lack the exit code');
  const recs = d.ctx.Dashboard.records();
  d.click(d.target('[data-run]', { 'data-run': String(recs.findIndex((r) => r.execution_id === 'immich-0')) }));
  const dlg = d.el('recordBody').innerHTML;
  expect(dlg.includes('What went wrong') && dlg.includes('Exit 239') && dlg.includes('maintainers only'),
    'the anonymous record dialog does not say the trace is withheld');

  const e = page('error-analysis.html', ['runs.js', 'error-analysis.js']);
  await e.ctx.ErrorPage.init();
  const idx = e.ctx.ErrorPage.data().causes.findIndex((c) => c.key === 'exit 239');
  e.click(e.target('[data-open]', { 'data-open': 'cause', 'data-idx': String(idx) }));
  await tick();
  expect(e.el('drillBox').innerHTML.includes('3 runs'), 'the anonymous cause drill-down lacks its runs');

  const s = page('script-analysis.html', ['runs.js', 'script-analysis.js']);
  await s.ctx.ScriptsPage.init();
  expect(s.el('scriptsBody').innerHTML.includes('Exit 239'), 'the anonymous immich row lacks its exit code');

  for (const [name, html] of [['log', d.el('logBody').innerHTML], ['record dialog', dlg], ['app pane', anonPane], ['failure matrix', anonMatrix],
    ['cause list', d.el('triageList').innerHTML], ['cause pane', d.el('triagePane').innerHTML], ['causes', e.el('causesBody').innerHTML],
    ['drill-down', e.el('drillBox').innerHTML], ['scripts table', s.el('scriptsBody').innerHTML]]) {
    const l = leaked(html);
    expect(!l.length, 'the anonymous ' + name + ' shows ' + l.join(', '));
  }

  // The password, entered in the open run dialog, shows that run's trace and reloads the page with traces.
  const result = { textContent: '' };
  const form = (pw) => ({
    elements: { password: { value: pw } }, querySelector: () => result,
    closest(sel) { return sel === '[data-unlock]' || sel === '#recordDialog' ? this : null; },
  });
  expect(dlg.includes('data-unlock') && dlg.includes('type="password"'), 'the anonymous record dialog has no password field');
  expect(!dlg.includes('data-issue') && !anonPane.includes('data-issue'), 'an issue can be created without the password');
  d.submit(form('wrong'));
  await tick();
  expect(result.textContent.includes('not accepted') && !d.el('recordBody').innerHTML.includes('npm ERR!'), 'a wrong password is not refused');
  d.submit(form(PASSWORD));
  await tick();
  expect(d.el('recordBody').innerHTML.includes('npm ERR! syscall write') && !d.el('recordBody').innerHTML.includes('data-unlock'),
    'the password does not show the trace in the open run dialog');
  expect(d.el('triageList').innerHTML.includes('npm ERR! code ENOSPC'), 'the page does not reload with messages after the password');

  // With the password the run and the open app offer an issue, sent with the password instead of a second prompt.
  expect(d.el('recordBody').innerHTML.includes('data-issue="run"') && d.el('triagePane').innerHTML.includes('data-issue="pane"'),
    'the password does not offer to create an issue');
  d.click(d.target('[data-issue="run"]', {}));
  expect(d.el('issueDialog').open && d.el('issueAuth').hidden === true && d.el('issuePassword').required === false,
    'the issue form asks for a second password');
  expect(d.el('issueTitle').value === '[Telemetry] immich: npm ERR! code ENOSPC' && d.el('issueBody').value.includes('npm ERR! errno -28'),
    'the issue form is not filled from the run: ' + d.el('issueTitle').value);
  d.el('issueLabels').value = 'bug, telemetry';
  d.submit(d.target('#issueForm', {}));
  await tick();
  const sent = d.posts[0] || { body: {} };
  expect(sent.url === '/api/github/create-issue' && sent.auth === 'Bearer ' + PASSWORD && !('password' in sent.body) &&
    sent.body.labels.join() === 'bug,telemetry' && sent.body.title === '[Telemetry] immich: npm ERR! code ENOSPC',
  'the issue is not sent with the trace password: ' + JSON.stringify(sent).slice(0, 200));
  expect(d.el('issueResult').innerHTML.includes('https://github.com/o/r/issues/9'), 'the created issue is not linked');
  d.click(d.target('[data-issue="pane"]', {}));
  expect(d.el('issueTitle').value === '[Telemetry] npm ERR! code ENOSPC' && d.el('issueBody').value.includes('Distinct setups: 3'),
    'the issue form is not filled from the open cause: ' + d.el('issueTitle').value);
  d.click(d.target('[data-pick]', { 'data-pick': 'app', 'data-id': 'immich' }));
  await tick();
  d.click(d.target('[data-issue="pane"]', {}));
  expect(d.el('issueTitle').value === '[Telemetry] immich: npm ERR! code ENOSPC' && d.el('issueBody').value.includes('### Causes') &&
    d.el('issueBody').value.includes('Failing now: yes') && d.el('issueBody').value.includes('| npm ERR! code ENOSPC | 3 |'),
  'the issue form is not filled from the open app: ' + d.el('issueTitle').value);

  // A stored password the server no longer accepts is dropped instead of failing every request.
  const session = { tracePassword: 'rotated' };
  const stale = page('dashboard.html', ['runs.js', 'dashboard.js'], '', session);
  await stale.ctx.Dashboard.init();
  expect(stale.el('triageList').innerHTML.includes('immich') && !session.tracePassword, 'a rejected stored password breaks the page');
  return new Set([...d.missing(), ...e.missing(), ...s.missing(), ...stale.missing()]);
}

(async () => {
  const missing = new Set([...(await dashboard()), ...(await errorPage()), ...(await scriptsPage())]);
  if (anonymousFixtures) for (const id of await anonymous()) missing.add(id);
  for (const id of missing) fail('a script reads #' + id + ', which its template does not have');
  if (failures) {
    console.error('  ' + failures + ' problem(s)');
    process.exit(1);
  }
  console.log('  pages render: dashboard cards, error analysis with its panes, failure matrix, drill-downs and page scope, log, record dialog, ' +
    'error page tables, drill-down and export, scripts table and script dialog');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
