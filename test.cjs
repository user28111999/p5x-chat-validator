const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { html, scripts, loadApp } = require('./tests/load-app.cjs');
assert(!html.includes('RAW_REFERENCE_TEXT'));
assert(!html.includes('reference-display'));
assert(!/<style>|<script>/i.test(html), 'No inline stylesheets or scripts');
assert.equal(scripts.length, 6);
for (const script of scripts) assert(!fs.readFileSync(path.join(__dirname, script), 'utf8').includes('RAW_REFERENCE_TEXT'));
let downloads = [];
class El {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.handlers = {};
    this.value = '';
    this.textContent = '';
    this.checked = false;
    this.hidden = false;
  }
  append(...x) {
    this.children.push(...x);
  }
  replaceChildren(...x) {
    this.children = x;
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
    if (this.tag === 'a')downloads.push(this.download); else this.handlers.click?.({ target: this });
  }
  get innerText() {
    return this.textContent + this.children.map(c => c.innerText || c.textContent || '').join(' ');
  }
}
const els = new Map();
for (const m of html.matchAll(/\bid="([^"]+)"/g))els.set(m[1], new El());
els.get('message').value = 'Dude got';
els.get('result').value = 'blocked';
els.get('platform').value = 'Unspecified';
const storage = new Map();
const doc = {
  getElementById: id => {
    if (id === 'cloud-label' && !els.has(id)) return null;
    assert(els.has(id), 'Unknown element ' + id);
    return els.get(id);
  },
  createElement: tag => new El(tag),
  createTextNode: text => ({ textContent: text }),
  body: new El('body')
};
let clipboard = '';
const sandbox = {
  document: doc,
  console,
  localStorage: { getItem: k => storage.get(k) || null, setItem:(k, v) => storage.set(k, v) },
  navigator: { clipboard: { writeText: async s => {
    clipboard = s;
  } } },
  URL,
  Blob,
  setTimeout:() => 0
};
loadApp(sandbox);
const run = s => vm.runInContext(s, sandbox), val = id => els.get(id).textContent, msg = s => {
  els.get('message').value = s;
  run('renderAnalysis()');
};
assert.equal(val('status-title'), 'Reported blocked');
assert.match(els.get('hits').innerText, /dego/);
assert.equal(run("rangesFor('Dude got','dego',true)[0].start"), 2);
assert.equal(run("rangesFor('Dude got','dego',true)[0].end"), 7);
msg('Something');
assert.match(els.get('hits').innerText, /meth/);
msg('Happened');
assert.equal(val('match-count'), '2 matches');
assert.match(els.get('hits').innerText, /pene/);
msg('SEGA');
assert.equal(val('status-title'), 'Reported blocked');
assert.match(els.get('hits').innerText, /Best-fit gap hypothesis/);
msg('smegma');
assert.match(els.get('hits').innerText, /Best-fit gap hypothesis/);
msg('see game');
assert.equal(val('status-title'), 'Reported blocked');
msg('Senegal');
assert.equal(val('status-title'), 'Reported blocked');
msg('sea glass');
assert.equal(val('status-title'), 'Reported blocked');
msg('send a game');
assert.equal(val('status-title'), 'Reported blocked');
msg('seagull');
assert.equal(val('status-title'), 'Reported accepted');
msg('sugar');
assert.equal(val('status-title'), 'Reported accepted');
msg('sssssssssseeeeeeggggggeeeeeeeaaaaa');
assert.equal(val('status-title'), 'Reported accepted');
// Regression: the peer meant the full A-Z alphabet, not exclusion of A/Z.
assert.equal(run('SEGA_MODELS.at(-1)[0]'), 'Provisional classes A–Z · not S · not S/E');
assert.equal(run('modelScores().at(-1).correct'), 10);
assert.equal(run('modelScores().at(-1).clean'), 9);
assert.equal(run('modelScores()[6].correct'), 12);
console.log('Model agreement:', run('JSON.stringify(modelScores().map(m=>m.correct))'));
console.log('Without confounds:', run('JSON.stringify(modelScores().map(m=>m.clean))'));
msg('see green apple');
assert.equal(val('status-title'), 'Reported blocked');
assert.match(els.get('hits').innerText, /Best-fit gap hypothesis/);
msg('see green grapes');
assert.match(els.get('hits').innerText, /rape/);
assert.match(val('alternative-triggers'), /SEGA/);
assert.equal(els.get('alternative-triggers').hidden, false);
msg('analysis');
assert.match(els.get('hits').innerText, /anal/);
msg('segeeeeeeeea');
assert.equal(val('status-title'), 'Reported accepted');
assert.equal(run("boundedSegaRanges('segeeeeeeeea',6).length"), 0);
msg('$egea');
assert.equal(val('status-title'), 'Reported blocked');
assert.equal(run("boundedSegaRanges('$egea',6).length"), 0);
assert.equal(run("gappedSegaRanges('see green apple').length"), 0);
assert.equal(run("gappedSegaRanges('see green grapes').length"), 1);
assert.equal(run("gappedSegaRanges('s'.repeat(3990)+'ega').length"), 1);
assert.equal(run("boundedSegaRanges('s'.repeat(3990)+'ega',6).length"), 1);
msg("you're right, i shouldn't");
assert.equal(val('status-title'), 'Reported blocked');
msg('Something else');
assert.equal(val('status-title'), 'Possible trigger');
msg('hello there');
assert.equal(val('status-title'), 'No known matches');
els.get('useCandidates').checked = true;
run('renderAnalysis()');
assert.equal(val('status-title'), 'Reported blocked (bulk)');
assert.match(els.get('hits').innerText, /the/);
els.get('useCandidates').checked = false;
msg('Dude   got');
assert.equal(val('status-title'), 'Reported blocked');
msg('foo\u061cbar');
assert.equal(els.get('format-warning').hidden, false);
msg('');
assert.equal(val('status-title'), 'Enter a message');
msg('Firecracker Rin');
assert.match(els.get('hits').innerText, /crack/);
assert.equal(run('REFERENCE_WORDS.length'), 130);
assert.equal(run("findHits(REFERENCE_WORDS.find(t=>!HYPOTHESES.some(h=>t.includes(h.term))),true).some(x=>x.kind==='reference')"), true);
assert.equal(run("findHits('crack',true).filter(x=>x.term==='crack').length"), 1);
msg('chocolate');
assert.equal(val('status-title'), 'Reported blocked');
msg('choco');
assert.equal(val('status-title'), 'Reported accepted');
msg('chokolate');
assert.equal(val('status-title'), 'Reported accepted');
msg('cunt');
assert.equal(val('status-title'), 'Reported blocked');
els.get('keyword-search').value = 'cunt';
run('renderKeywords()');
assert.match(els.get('keyword-body').innerText, /Reported blocked/);
els.get('keyword-search').value = 'allergic';
run('renderKeywords()');
assert.match(els.get('keyword-body').innerText, /Reported blocked/);
assert.match(els.get('keyword-body').innerText, /Bulk designation/);
els.get('keyword-search').value = '';
run('renderKeywords()');
els.get('keyword-input').value = 'customkeyword';
els.get('keyword-form').handlers.submit({ preventDefault() {} });
assert.equal(run('customKeywords.length'), 1);
msg('customkeyword');
assert.match(els.get('hits').innerText, /Reported blocked/);
els.get('keyword-search').value = 'customkeyword';
run('renderKeywords()');
els.get('keyword-body').children[0].children.at(- 1).children[0].click();
assert.equal(run('customKeywords.length'), 0);
els.get('add-report').click();
assert.equal(els.get('report-dialog').open, true);
assert.equal(els.get('phrase').value, '');
els.get('dialog-cancel').click();
assert.equal(els.get('report-dialog').open, false);
msg('Happened');
els.get('use-message').click();
assert.equal(els.get('phrase').value, 'Happened');
assert.equal(els.get('report-dialog').open, true);
els.get('result').value = 'passed';
els.get('platform').value = 'PC';
els.get('language').value = 'English';
els.get('report-form').handlers.submit({ preventDefault() {} });
assert.equal(val('status-title'), 'Conflicting in-game reports');
assert.equal(els.get('report-dialog').open, false);
assert.equal(run('getReports().length'), 23);
assert.equal(JSON.parse(storage.get('p5x-chat-validator-v1')).length, 1);
assert.equal(run("quoteCsv('=1+1')"), "\"'=1+1\"");
els.get('export').click();
els.get('export-csv').click();
assert.deepEqual(downloads, ['p5x-chat-reports.json', 'p5x-chat-reports.csv']);
(async () => {
  els.get('file').files = [
    {
      size: 200,
      text: async () => JSON.stringify({
        schemaVersion: 1,
        reports: [
          { phrase: 'Example phrase', result: 'blocked' },
          { phrase: 'Example phrase', result: 'blocked' },
          { phrase: '', result: 'bad' }
        ],
        keywords: ['importedkeyword', 'importedkeyword']
      })
    }
  ];
  await els.get('file').handlers.change();
  assert.equal(run('getReports().length'), 24);
  assert.equal(run('customKeywords.length'), 1);
  assert.match(val('notice'), /1 new reports imported; 1 invalid/);
  els.get('report-search').value = 'Example phrase';
  run('renderReports()');
  assert.equal(els.get('report-body').children.length, 1);
  const remove = els.get('report-body').children[0].children.at(- 1).children[0];
  remove.click();
  assert.equal(run('getReports().length'), 23);
  await els.get('copy-report').handlers.click();
  assert.match(clipboard, /P5X chat filter false positives/);
  console.log('PASS: matching, model scores, modal open/prefill/save/cancel, keyword CRUD and import, public source omission, Unicode notice, report storage, exports, removal, bug report.');
})().catch (err => {
  console.error(err);
  process.exit(1)
});
