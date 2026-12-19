'use strict';

// DOM helpers, report dialog, and render functions.

const $ = id => document.getElementById(id);

function node(tag, text, cls) {
  const x = document.createElement(tag);
  if (text !== undefined) x.textContent = text;
  if (cls) x.className = cls;
  return x;
}

function renderModelFit() {
  const host = $('model-fit'), table = node('table'), head = node('thead'), header = node('tr'), body = node('tbody');
  const tests = currentTests(), cleanCount = tests.filter(t => !t[2]).length;
  for (const txt of ['Hypothesis', 'All trials', 'Without two confounds']) header.append(node('th', txt));
  head.append(header);
  table.append(head);
  for (const model of modelScores()) {
    const row = node('tr');
    row.append(node('td', model.name), node('td', model.correct + ' / ' + tests.length), node('td', model.clean + ' / ' + cleanCount));
    body.append(row);
  }
  table.append(body);
  const trialTable = node('table'), trialHead = node('thead'), trialHeader = node('tr'), trialBody = node('tbody');
  for (const txt of ['Player test', 'Actual outcome', 'Bounded-gap prediction', 'Other possible cause']) trialHeader.append(node('th', txt));
  trialHead.append(trialHeader);
  trialTable.append(trialHead);
  for (const [phrase, result, confound] of tests) {
    const row = node('tr'), pred = boundedSegaRanges(phrase, [6, 6, 5]).length ? 'blocked': 'not detected';
    row.append(node('td', phrase, 'chip blocked'), node('td', result === 'blocked' ? 'Blocked': 'Accepted'), node('td', pred), node('td', confound || (phrase === '$egea' ? 'Unexplained by SEGA models': 'No specific alternative established')));
    trialBody.append(row);
  }
  trialTable.append(trialBody);
  host.replaceChildren(table, node('h3', 'Test-by-test evidence'), trialTable);
  if (CLOUD.loaded && CLOUD.rules.length) {
    const rules = node('div');
    rules.append(node('h3', 'Shared rule notes'));
    for (const rule of CLOUD.rules) {
      rules.append(node('p', rule.name + ' — ' + rule.description, 'small muted'));
    }
    host.append(rules);
  }
}

function renderAnalysis() {
  const text = $('message').value, norm = normalize(text);
  $('charcount').textContent = Array.from(text).length + ' / 60 characters (in-game limit)' + (Array.from(text).length > 60 ? ' · diagnostic input exceeds chat limit': '');
  const hits = findHits(text, $('useCandidates').checked);
  const candidates = hits.filter(h => h.kind !== 'report');
  const alternative = $('alternative-triggers');
  alternative.hidden = candidates.length < 2;
  if (candidates.length >= 2) alternative.textContent = candidates.length + ' candidate signals: ' + candidates.slice(0, 12).map(h => h.term).join(', ') + (candidates.length > 12 ? '…': '') + '. Multiple matches are possible alternative explanations, not evidence that every term is blocked.';
  const passed = getReports().filter(r => r.result === 'passed' && normalize(r.phrase) === norm);
  const blocked = getReports().filter(r => r.result === 'blocked' && normalize(r.phrase) === norm);
  $('match-count').textContent = hits.length + ' ' + (hits.length === 1 ? 'match': 'matches');
  let level = 'none', title = 'No known matches', desc = 'This does not guarantee that the game will accept the message.';
  if (!norm) {
    level = '';
    title = 'Enter a message';
    desc = 'Matches will appear here.';
  }
  else if (passed.length && blocked.length) {
    level = 'possible';
    title = 'Conflicting in-game reports';
    desc = 'Both accepted and blocked outcomes have been recorded for this exact phrase.';
  }
  else if (blocked.length) {
    level = 'reported';
    title = 'Reported blocked';
    desc = 'This exact phrase was reported as censored. The reason is not verified.';
  }
  else if (passed.length) {
    level = hits.length ? 'possible': 'none';
    title = 'Reported accepted';
    desc = 'A player reported that this exact phrase passed; behavior may vary.';
  }
  else if (hits.some(h => h.kind !== 'reference')) {
    level = 'possible';
    title = 'Possible trigger';
    desc = 'A reported phrase or suspected rule matches. This is not a confirmed block.';
  }
  else if (hits.length) {
    level = 'possible';
    title = 'Reported blocked (bulk)';
    desc = 'Only bulk-designated keywords matched; the exact message has not been tested.';
  }
  $('status').dataset.level = level;
  $('status-title').textContent = title;
  $('status-detail').textContent = desc;
  const rangeList = hits.flatMap(h => h.ranges.map(r => ({ ...r, level: h.level })));
  const points = [...new Set([0, text.length, ...rangeList.flatMap(r => [r.start, r.end])])].sort((a, b) => a - b);
  const highlight = $('highlight');
  highlight.replaceChildren();
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i], end = points[i + 1], matching = rangeList.filter(r => r.start < end && r.end > start);
    const piece = text.slice(start, end);
    if (matching.length) highlight.append(node('mark', piece, matching.some(r => r.level === 'reported') ? 'reported': ''));
    else highlight.append(document.createTextNode(piece));
  }
  if (!text) highlight.textContent = '—';
  const hitlist = $('hits');
  hitlist.replaceChildren();
  for (const h of hits.slice(0, 40)) {
    const item = node('div', undefined, 'hit'), title = node('div', undefined, 'hit-title');
    title.append(node('code', h.term), node('span', h.label, 'chip ' + (h.level === 'reported' ? 'reported': '')));
    item.append(title, node('p', h.description, 'subline'));
    hitlist.append(item);
  }
  if (hits.length > 40) hitlist.append(node('p', 'Additional matches omitted from display.', 'small muted'));
  const formats = text.match(fmt) || [];
  const warning = $('format-warning');
  warning.hidden = !formats.length;
  if (formats.length) warning.textContent = String(formats.length) + ' invisible Unicode format character(s) detected in your input. They may change display or matching behavior.';
}

function renderKeywords() {
  const query = normalize($('keyword-search').value), all = keywordEntries(), rows = all.filter(r => r.term.includes(query)), reports = getReports(), body = $('keyword-body');
  $('keyword-count').textContent = all.length + ' keywords';
  $('keyword-summary').textContent = rows.length + ' displayed · ' + customKeywords.length + ' locally added';
  body.replaceChildren();
  for (const r of rows) {
    const tr = node('tr'), term = node('td', r.term, 'phrase'), evidence = node('td'), action = node('td');
    const hits = reports.filter(t => normalize(t.phrase) === r.term), blocked = hits.some(t => t.result === 'blocked'), passed = hits.some(t => t.result === 'passed');
    evidence.append(node('span', blocked && passed ? 'Conflicting reports': blocked ? 'Reported blocked': passed ? 'Reported accepted': 'Reported blocked', 'chip ' + (blocked && !passed ? 'blocked': passed && !blocked ? 'passed': '')), node('span', r.source + (blocked || passed ? ' · Individual report': ' · Bulk designation; not individually tested'), 'report-source'));
    if (r.custom) {
      const btn = node('button', 'Remove', 'btn quiet');
      btn.type = 'button';
      btn.addEventListener('click',() => {
        customKeywords = customKeywords.filter(t => t !== r.term);
        storeKeywords();
        renderKeywords();
        renderAnalysis();
      });
      action.append(btn);
    } else action.textContent = 'Built-in';
    tr.append(term, evidence, action);
    body.append(tr);
  }
  if (!rows.length) {
    const tr = node('tr'), td = node('td', 'No matching keywords.', 'empty');
    td.colSpan = 3;
    tr.append(td);
    body.append(tr);
  }
}

function renderReports() {
  const q = $('report-search').value.toLowerCase(), all = getReports(), rows = all.filter(r => Object.values(r).some(v => v.toLowerCase().includes(q)));
  $('report-summary').textContent = all.length + ' reports · ' + saved.length + ' locally added' + (persist ? '': ' · browser storage unavailable');
  const body = $('report-body');
  body.replaceChildren();
  for (const r of rows) {
    const tr = node('tr'), phrase = node('td', r.phrase, 'phrase'), outcome = node('td'), source = node('td', r.source), action = node('td');
    outcome.append(node('span', r.result === 'blocked' ? 'Blocked': 'Accepted', 'chip ' + r.result));
    const build = node('td', r.language);
    build.append(node('span', r.version, 'report-source'));
    if (r.notes) source.append(node('span', r.notes, 'report-source'));
    const index = saved.findIndex(x => makeKey(x) === makeKey(r));
    if (index !== - 1) {
      const btn = node('button', 'Remove', 'btn quiet');
      btn.type = 'button';
      btn.addEventListener('click',() => {
        saved.splice(index, 1);
        store();
        renderReports();
        renderKeywords();
        renderAnalysis();
      });
      action.append(btn);
    } else action.textContent = 'Built-in';
    tr.append(phrase, outcome, node('td', r.platform), build, source, action);
    body.append(tr);
  }
  if (!rows.length) {
    const tr = node('tr'), td = node('td', 'No matching reports.', 'empty');
    td.colSpan = 6;
    tr.append(td);
    body.append(tr);
  }
}

function status(text) {
  $('notice').textContent = text;
}

function openReport(prefill = false) {
  $('phrase').value = prefill ? $('message').value.slice(0, 300): '';
  $('save-message').textContent = '';
  $('result').value = 'blocked';
  $('notes').value = '';
  $('report-dialog').showModal();
  $('phrase').focus();
}

function closeReport() {
  $('report-dialog').close();
}
