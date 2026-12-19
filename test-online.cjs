const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { html, loadApp } = require('./tests/load-app.cjs');
class El {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.handlers = {};
    this.dataset = {};
    this.textContent = '';
    this.value = '';
    this.checked = false;
    this.hidden = false;
    this.disabled = false;
    this.open = false;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
    this.textContent = '';
  }
  addEventListener(event, fn) {
    this.handlers[event] = fn;
  }
  focus() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  remove() {}
  click() {
    return this.handlers.click?.({ target: this });
  }
  get innerText() {
    return this.textContent + this.children.map(c => c.innerText || c.textContent || '').join(' ');
  }
}
const els = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], new El()]));
els.get('message').value = 'online phrase';
els.get('platform').value = 'PC';
els.get('result').value = 'blocked';
const calls = [], storage = new Map(), session = { user: { id: 'test-user' } };
let currentSession = session, failReads = false, listener;
const data = {
  p5x_reports: [
    {
      id: 'one',
      phrase: 'online phrase',
      result: 'blocked',
      platform: 'PC',
      language: 'English',
      version: 'Global',
      notes: 'Reported',
      source: 'User test',
      moderation_status: 'approved'
    },
    { id: 'two', phrase: 'pending phrase', result: 'blocked', moderation_status: 'pending' }
  ],
  p5x_keywords: [{ id: 'k', term: 'sharedword', source: 'Community', moderation_status: 'approved' }],
  p5x_matching_rules: [{ id: 'rule', name: 'Public test rule', description: 'Source note' }],
  p5x_rule_tests: [{ id: 't', phrase: 'SEGA', result: 'blocked', position: 1 }]
};
class Query {
  constructor(t) {
    this.t = t;
  }
  select(columns, options) {
    this.columns = columns;
    this.options = options;
    return this;
  }
  order() {
    return this;
  }
  range() {
    return this;
  }
  eq(k, v) {
    this.filter = [k, v];
    return this;
  }
  then(resolve, reject) {
    calls.push({ type: 'read', table: this.t, columns: this.columns, filter: this.filter });
    return Promise.resolve(failReads ? { error: { message: 'Offline' } }: {
      data:(data[this.t] || []).filter(r => !this.filter || r[this.filter[0]] === this.filter[1]),
      count: this.options?.head ? 1: undefined
    }).then(resolve, reject);
  }
  async insert(payload) {
    calls.push({ type: 'insert', table: this.t, payload });
    return { error: null };
  }
}
const client = {
  from: t => new Query(t),
  auth: {
    getSession: async () => ({ data: { session: currentSession } }),
    onAuthStateChange: fn => {
      listener = fn;
    },
    signInWithOtp: async args => {
      calls.push({ type: 'auth', args });
      return {};
    },
    signOut: async () => {
      currentSession = null;
      return {};
    }
  }
};
const win = {
  P5X_CONFIG: { supabaseUrl: 'https://test.supabase.co', publishableKey: 'sb_publishable_fake' },
  supabase: { createClient:() => client },
  location: { origin: 'https://example.github.io', pathname: '/p5x-chat-validator/' }
};
const sandbox = {
  window: win,
  document: {
    getElementById: id => {
      if (id === 'cloud-label' && !els.has(id)) return null;
    assert(els.has(id), id);
      return els.get(id);
    },
    createElement: t => new El(t),
    createTextNode: t => ({ textContent: t }),
    body: new El()
  },
  console,
  localStorage: { getItem: k => storage.get(k) || null, setItem:(k, v) => storage.set(k, v) },
  URL,
  Blob,
  setTimeout:() => 0
};
// Regression: the connection-status badge is optional.
els.delete('cloud-label');
loadApp(sandbox);
const run = s => vm.runInContext(s, sandbox), val = id => els.get(id).textContent;
(async () => {
  for (let i = 0; i < 20 && !run('CLOUD.loaded'); i++)await new Promise(r => setImmediate(r));
  assert.equal(run('CLOUD.loaded'), true);
  assert.equal(run('getReports().length'), 1);
  assert.equal(val('status-title'), 'Reported blocked');
  assert.equal(run('keywordEntries().length'), 1);
  assert.equal(run("getReports().some(r=>r.phrase==='pending phrase')"), false);
  assert.equal(els.get('submit-cloud-report').disabled, false);
  els.get('add-report').click();
  els.get('phrase').value = 'new ordinary phrase';
  await els.get('submit-cloud-report').click();
  const report = calls.find(x => x.type === 'insert' && x.table === 'p5x_reports');
  assert.equal(report.payload.phrase, 'new ordinary phrase');
  assert.equal(report.payload.moderation_status, undefined);
  assert.equal(report.payload.submitted_by, undefined);
  assert.equal(report.payload.source, undefined);
  assert.equal(els.get('report-dialog').open, false);
  assert.match(val('notice'), /moderation queue/);
  els.get('keyword-input').value = 'newkeyword';
  await els.get('submit-cloud-keyword').click();
  const keyword = calls.find(x => x.type === 'insert' && x.table === 'p5x_keywords');
  assert.equal(keyword.payload.term, 'newkeyword');
  assert.equal(Object.keys(keyword.payload).length, 1);
  await els.get('auth-button').click();
  assert.equal(els.get('submit-cloud-report').disabled, true);
  await els.get('auth-button').click();
  assert.equal(els.get('auth-dialog').open, true);
  els.get('auth-email').value = 'test@example.com';
  await els.get('auth-form').handlers.submit({ preventDefault() {} });
  assert.equal(calls.find(x => x.type === 'auth').args.options.emailRedirectTo, 'https://example.github.io/p5x-chat-validator/');
  failReads = true;
  await run('refreshCloud()');
  assert.equal(run('CLOUD.loaded'), false);
  assert.equal(run('getReports().length'), 22);
  assert.match(val('cloud-count'), /bundled evidence/);
  assert.equal(run("validPublicConfig({supabaseUrl:'https://test.supabase.co',publishableKey:'sb_secret_x'})"), false);
  console.log('PASS: approved cloud sync, pending isolation, keyword sync, sanitized insert payloads, sign-in/sign-out, pending submission feedback, outage fallback, secret key rejection.');
})().catch (err => {
  console.error(err);
  process.exit(1)
});
