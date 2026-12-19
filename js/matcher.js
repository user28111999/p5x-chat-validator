'use strict';

// Text normalization, matching rules, model scoring and hit detection.

const fmt = /\p{Cf}/gu;
const normalize = s => s.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().trim().replace(/\s+/gu, ' ');

function mapped(s, compact = false) {
  let out = '', indices = [];
  for (let i = 0; i < s.length;) {
    const c = String.fromCodePoint(s.codePointAt(i)), end = i + c.length;
    if (!/\p{Cf}/u.test(c) && !(compact && /\s/u.test(c))) {
      const n = c.normalize('NFKC').toLowerCase();
      out += n;
      for (let j = 0; j < n.length; j++) indices.push({ start: i, end });
    }
    i = end;
  }
  return { out, indices };
}

function rangesFor(text, term, compact = false) {
  const r = mapped(text, compact), needle = mapped(term, compact).out;
  if (!needle) return [];
  let i = 0, out = [];
  while ((i = r.out.indexOf(needle, i)) !== - 1) {
    out.push({ start: r.indices[i].start, end: r.indices[i + needle.length - 1].end });
    i += Math.max(needle.length, 1);
    if (out.length >= 100) break;
  }
  return out;
}

function gappedSegaRanges(text) {
  // Linear scan equivalent to finding S, E, G, A in order on one line,
  // with a new E after G requiring another G before the final A.
  const r = mapped(text, false), out = [];
  let stage = 0, start = - 1;
  for (let i = 0; i < r.out.length; i++) {
    const c = r.out[i];
    if (/[\r\n\u2028\u2029]/.test(c)) {
      stage = 0;
      start = - 1;
      continue;
    }
    if (stage === 0) {
      if (c === 's') {
        stage = 1;
        start = i;
      }
    }
    else if (stage === 1) {
      if (c === 's') start = i; else if (c === 'e') stage = 2;
    }
    else if (stage === 2) {
      if (c === 'g') stage = 3;
    }
    else if (stage === 3) {
      if (c === 'e') stage = 2;
      else if (c === 'a') {
        out.push({ start: r.indices[start].start, end: r.indices[i].end });
        stage = 0;
        start = - 1;
        if (out.length >= 100) break;
      }
    }
  }
  return out;
}

function boundedSegaRanges(text, maxGap = 6) {
  // Bounded patterns have a fixed search window and independent per-gap limits.
  const [a, b, c] = Array.isArray(maxGap) ? maxGap: [maxGap, maxGap, maxGap];
  const r = mapped(text, false), out = [], regex = new RegExp('s.{0,' + a + '}?e.{0,' + b + '}?g.{0,' + c + '}?a', 'gu');
  for (const m of r.out.matchAll(regex)) {
    const start = m.index, end = start + m[0].length;
    out.push({ start: r.indices[start].start, end: r.indices[end - 1].end });
    if (out.length >= 100) break;
  }
  return out;
}

function excludedGapRanges(text) {
  // Experimental only: literal A/Z excluded in S–E, S in E–G, S/E in G–A.
  // Limits are provisional; this rule is NOT the primary live detector.
  const r = mapped(text, false), out = [];
  const re = /s[^az\r\n\u2028\u2029]{0,6}?e[^s\r\n\u2028\u2029]{0,6}?g[^se\r\n\u2028\u2029]{0,5}?a/gu;
  for (const m of r.out.matchAll(re)) {
    const i = m.index, j = i + m[0].length;
    out.push({ start: r.indices[i].start, end: r.indices[j - 1].end });
    if (out.length >= 100) break;
  }
  return out;
}
const SEGA_MODELS = [
  ['Literal substring', s => /sega/i.test(s)],
  ['One character per gap', s => /s.?e.?g.?a/i.test(s)],
  ['Unrestricted gaps', s => /s.*e.*g.*a/i.test(s)],
  ['E resets after G', s => gappedSegaRanges(s).length > 0],
  ['At most five characters per gap', s => boundedSegaRanges(s, 5).length > 0],
  ['At most six characters per gap', s => boundedSegaRanges(s, 6).length > 0],
  ['Provisional limits 6 / 6 / 5', s => boundedSegaRanges(s, [6, 6, 5]).length > 0],
  ['Provisional exclusions A/Z · S · S/E', s => excludedGapRanges(s).length > 0]
];

function currentTests() {
  return CLOUD.loaded ? CLOUD.tests: SEGA_TESTS;
}

function modelScores() {
  const tests = currentTests();
  return SEGA_MODELS.map(([name, match]) => ({
    name,
    correct: tests.filter(([phrase, result]) => match(phrase) === (result === 'blocked')).length,
    clean: tests.filter(([phrase, result, confound]) => !confound && match(phrase) === (result === 'blocked')).length
  }));
}

function findHits(text, includeReference) {
  const norm = normalize(text), hits = [], reports = getReports();
  for (const r of reports) {
    if (r.result !== 'blocked') continue;
    const exact = norm === normalize(r.phrase);
    const ranges = rangesFor(text, r.phrase, false);
    if (!exact && !ranges.length) continue;
    const same = reports.filter(t => normalize(t.phrase) === normalize(r.phrase));
    const passed = same.filter(t => t.result === 'passed');
    if (hits.some(h => h.kind === 'report' && normalize(h.term) === normalize(r.phrase))) continue;
    hits.push({
      term: r.phrase,
      kind: 'report',
      label: exact ? (passed.length ? 'Conflicting reports': 'Reported blocked'): 'Reported phrase within message',
      level: exact && !passed.length ? 'reported': 'possible',
      description:(exact ? 'Exact reported phrase; not a live game test.': 'A reported blocked phrase occurs within this message.') + (passed.length ? ' Accepted reports also exist.': ''),
      ranges: exact && !ranges.length ? [{ start: 0, end: text.length }]: ranges
    });
  }
  for (const h of HYPOTHESES) {
    const ranges = h.mode === 'bounded' ? boundedSegaRanges(text, [6, 6, 5]): rangesFor(text, h.term, h.mode === 'compact');
    if (ranges.length) hits.push({
      ...h,
      kind: 'hypothesis',
      label: h.mode === 'bounded' ? (boundedSegaRanges(text, 5).length ? 'Best-fit gap hypothesis': 'Threshold-dependent hypothesis'): 'Reported blocked',
      level: 'possible',
      ranges
    });
  }
  for (const term of customKeywords) {
    if (hits.some(h => normalize(h.term) === normalize(term))) continue;
    const ranges = rangesFor(text, term);
    if (ranges.length) hits.push({
      term,
      kind: 'custom',
      label: 'Reported blocked',
      level: 'possible',
      description: 'Local keyword classified as reported blocked; not an individual in-game test.',
      ranges
    });
  }
  if (includeReference) {
    for (const term of (CLOUD.loaded ? CLOUD.keywords.map(k => k.term): REFERENCE_WORDS)) {
      if (hits.some(h => normalize(h.term) === normalize(term))) continue;
      const ranges = rangesFor(text, term);
      if (ranges.length) hits.push({
        term,
        kind: 'reference',
        label: 'Reported blocked',
        level: 'possible',
        description: 'Bulk-reported designation from the supplied reference file; individual in-game outcome unverified.',
        ranges
      });
    }
  }
  return hits;
}
