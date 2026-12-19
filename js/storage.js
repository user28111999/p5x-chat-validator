'use strict';

// Shared application state, local persistence and record validation.

const CLOUD = {
  client: null,
  configured: false,
  loaded: false,
  session: null,
  reports: [],
  keywords: [],
  rules: [],
  tests: [],
  pending: 0,
  pendingKeywords: 0
};
const KEY = 'p5x-chat-validator-v1', BLACKLIST_KEY = 'p5x-chat-validator-keywords-v1';

function makeKey(r) {
  return [normalize(r.phrase), r.result, r.platform, r.language, r.version, r.notes, r.source].join('\0')
}

function parseRecord(r, source = 'Imported') {
  if (!r || typeof r !== 'object' || typeof r.phrase !== 'string' || !r.phrase.trim() || r.phrase.length > 300 || !['blocked', 'passed'].includes(r.result)) return null;
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n): '';
  return {
    phrase: r.phrase.trim(),
    result: r.result,
    platform: str(r.platform, 40) || 'Unspecified',
    language: str(r.language, 50) || 'Unspecified',
    version: str(r.version, 80) || 'Unknown',
    notes: str(r.notes, 300),
    source: str(r.source, 40) || source
  };
}
let saved = [], customKeywords = [], persist = true;
try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    const a = JSON.parse(raw);
    if (Array.isArray(a)) saved = a.map(r => parseRecord(r)).filter(Boolean);
  }
} catch (e) {
  persist = false;
}

function parseKeyword(value) {
  if (typeof value !== 'string') return null;
  const term = normalize(value);
  return term && term.length <= 80 ? term: null;
}
try {
  const raw = localStorage.getItem(BLACKLIST_KEY);
  if (raw) {
    const a = JSON.parse(raw);
    if (Array.isArray(a)) customKeywords = [...new Set(a.map(parseKeyword).filter(Boolean))].slice(0, 1000);
  }
} catch (e) {
  persist = false;
}

function storeKeywords() {
  try {
    localStorage.setItem(BLACKLIST_KEY, JSON.stringify(customKeywords));
  } catch (e) {
    persist = false;
  }
}

function keywordEntries() {
  const base = new Map();
  if (CLOUD.loaded) {
    for (const k of CLOUD.keywords) base.set(k.term, { term: k.term, source: k.source, custom: false });
  }
  else {
    for (const term of REFERENCE_WORDS) base.set(term, { term, source: 'Reference file', custom: false });
    for (const h of HYPOTHESES) {
      const term = normalize(h.term);
      if (!base.has(term)) base.set(term, { term, source: 'Nominated hypothesis', custom: false });
    }
  }
  for (const term of customKeywords) {
    if (!base.has(term)) base.set(term, { term, source: 'Local keyword', custom: true });
  }
  return [...base.values()].sort((a, b) => a.term.localeCompare(b.term));
}

function getReports() {
  let map = new Map();
  for (const r of [...(CLOUD.loaded ? CLOUD.reports: SEEDS), ...saved]) map.set(makeKey(r), r);
  return [...map.values()];
}

function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
    persist = true;
  } catch (e) {
    persist = false;
  }
}

function addRecord(r) {
  const k = makeKey(r);
  if (getReports().some(x => makeKey(x) === k)) return false;
  saved.push(r);
  return true;
}
