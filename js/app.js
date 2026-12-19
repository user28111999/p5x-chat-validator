'use strict';

// Local event handlers, import/export and application startup.

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function quoteCsv(v) {
  let s = String(v);
  if (/^\s*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
$('message').addEventListener('input', renderAnalysis);
$('useCandidates').addEventListener('change', renderAnalysis);
$('clear').addEventListener('click',() => {
  $('message').value = '';
  renderAnalysis();
  $('message').focus();
});
$('samples').addEventListener('click', e => {
  if (e.target.dataset.sample) {
    $('message').value = e.target.dataset.sample;
    renderAnalysis();
  }
});
$('use-message').addEventListener('click',() => openReport(true));
$('add-report').addEventListener('click',() => openReport(false));
$('dialog-close').addEventListener('click', closeReport);
$('dialog-cancel').addEventListener('click', closeReport);
$('report-dialog').addEventListener('click', e => {
  if (e.target === $('report-dialog')) closeReport();
});
$('keyword-search').addEventListener('input', renderKeywords);
$('keyword-form').addEventListener('submit', e => {
  e.preventDefault();
  const term = parseKeyword($('keyword-input').value);
  if (!term) {
    $('keyword-notice').textContent = 'Enter a keyword of 1–80 characters.';
    return;
  }
  if (keywordEntries().some(x => x.term === term)) {
    $('keyword-notice').textContent = 'That keyword already exists.';
    return;
  }
  if (customKeywords.length >= 1000) {
    $('keyword-notice').textContent = 'Local keyword limit reached.';
    return;
  }
  customKeywords.push(term);
  storeKeywords();
  $('keyword-input').value = '';
  $('keyword-notice').textContent = 'Keyword added and marked reported blocked (local designation; not individually tested).';
  renderKeywords();
  renderAnalysis();
});
$('report-form').addEventListener('submit', e => {
  e.preventDefault();
  const record = parseRecord({
    phrase: $('phrase').value,
    result: $('result').value,
    platform: $('platform').value,
    language: $('language').value,
    version: $('version').value,
    notes: $('notes').value,
    source: 'Player test'
  });
  if (!record) return;
  const added = addRecord(record);
  store();
  renderReports();
  renderKeywords();
  renderAnalysis();
  if (added) {
    status(persist ? 'Player report saved.': 'Report added; export JSON to preserve it.');
    closeReport();
  } else $('save-message').textContent = 'An identical result already exists.';
});
$('report-search').addEventListener('input', renderReports);
$('export').addEventListener('click',() => {
  download('p5x-chat-reports.json', JSON.stringify({
    schemaVersion: 1,
    reports: getReports(),
    keywords: customKeywords,
    bulkKeywordDesignation: 'reported blocked; individual in-game outcomes unverified'
  }, null, 2), 'application/json');
  status('JSON export prepared.');
});
$('export-csv').addEventListener('click',() => {
  const fields = ['phrase', 'result', 'platform', 'language', 'version', 'source', 'notes'];
  download('p5x-chat-reports.csv', '\uFEFF' + [fields.join(','), ...getReports().map(r => fields.map(k => quoteCsv(r[k])).join(','))].join('\r\n'), 'text/csv;charset=utf-8');
  status('CSV export prepared.');
});
$('import').addEventListener('click',() => $('file').click());
$('file').addEventListener('change', async () => {
  const f = $('file').files[0];
  if (!f) return;
  try {
    if (f.size > 2e6) throw Error('File exceeds the 2 MB limit.');
    const data = JSON.parse(await f.text());
    if (data.schemaVersion !== 1 || !Array.isArray(data.reports)) throw Error('Expected a version 1 report export.');
    if (data.reports.length > 5000) throw Error('Too many records.');
    let added = 0, invalid = 0;
    for (const x of data.reports) {
      const r = parseRecord(x);
      if (!r) invalid++; else if (addRecord(r)) added++;
    }
    let keywordAdded = 0;
    if (Array.isArray(data.keywords)) {
      for (const value of data.keywords.slice(0, 1000)) {
        const term = parseKeyword(value);
        if (term && customKeywords.length < 1000 && !keywordEntries().some(x => x.term === term)) {
          customKeywords.push(term);
          keywordAdded++;
        }
      }
    }
    store();
    storeKeywords();
    renderReports();
    renderKeywords();
    renderAnalysis();
    status(added + ' new reports imported; ' + invalid + ' invalid entries skipped. ' + keywordAdded + ' new keywords. Identical reports are deduplicated.');
  } catch (error) {
    status('Import failed: ' + error.message);
  } finally {
    $('file').value = '';
  }
});
$('copy-report').addEventListener('click', async () => {
  const lines = getReports().map(r => '- ' + JSON.stringify(r.phrase) + ': ' + r.result + ' | ' + r.platform + ' | ' + r.language + ' | ' + r.version + ' | ' + r.source + (r.notes ? ' | ' + r.notes: ''));
  const report = 'Subject: P5X chat filter false positives\n\nOrdinary phrases are reportedly rejected by the in-game chat filter. Please review these reproducible reports and whitespace/substring matching.\n\n' + lines.join('\n') + '\n\nExpected: ordinary, non-abusive messages can be sent.\nActual: the cases marked Blocked are rejected.\n\nThese are player reports, not a verified server blacklist.';
  try {
    await navigator.clipboard.writeText(report);
    status('Bug report copied.');
  } catch {
    download('p5x-chat-bug-report.txt', report, 'text/plain');
    status('Clipboard unavailable; text report prepared instead.');
  }
});
renderAnalysis();
renderReports();
renderModelFit();
renderKeywords();
if (typeof window !== 'undefined') initCloud();
