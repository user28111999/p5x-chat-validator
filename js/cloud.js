'use strict';

// Supabase connection, synced data, authentication and submissions.

function cloudReady() {
  const connected = Boolean(CLOUD.client), signedIn = Boolean(CLOUD.session);
  $('auth-button').disabled = !connected;
  $('auth-button').textContent = signedIn ? 'Sign out': 'Sign in';
  $('refresh-cloud').disabled = !connected;
  $('submit-cloud-report').disabled = !connected || !signedIn;
  $('submit-cloud-keyword').disabled = !connected || !signedIn;
  // The header can omit this optional connection-status badge.
  const cloudLabel = $('cloud-label');
  if (cloudLabel) {
    cloudLabel.textContent = CLOUD.loaded ? (signedIn ? 'Community · signed in': 'Community · online'):(CLOUD.configured ? 'Community · offline fallback': 'Community · not configured');
  }
  if (CLOUD.loaded) $('cloud-count').textContent = CLOUD.reports.length + ' approved online reports · ' + CLOUD.keywords.length + ' approved online keywords' + (signedIn ? ' · ' + CLOUD.pending + ' pending reports · ' + CLOUD.pendingKeywords + ' pending keywords': '') + '.';
}
let cloudGeneration = 0;

async function listRows(table, columns, order, approved = false) {
  const rows = [];
  for (let offset = 0; offset < 10000; offset += 500) {
    let q = CLOUD.client.from(table).select(columns).order(order, { ascending: true }).range(offset, offset + 499);
    if (approved) q = q.eq('moderation_status', 'approved');
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 500) return rows;
  }
  throw new Error('Public data exceeded the 10,000-row sync limit. Contact the project maintainer.');
}

async function refreshCloud() {
  if (!CLOUD.client) return;
  const generation =++cloudGeneration;
  $('cloud-count').textContent = 'Refreshing community data…';
  try {
    const [reports, keywords, rules, tests] = await Promise.all([
      listRows('p5x_reports', 'id,phrase,result,platform,language,version,notes,source,moderation_status,created_at', 'id', true),
      listRows('p5x_keywords', 'id,term,source,moderation_status', 'id', true),
      listRows('p5x_matching_rules', 'id,name,description,parameters', 'id'),
      listRows('p5x_rule_tests', 'id,phrase,result,confound,position', 'position')
    ]);
    let pending = 0, pendingKeywords = 0;
    if (CLOUD.session) {
      const counts = await Promise.all([
        CLOUD.client.from('p5x_reports').select('id', { count: 'exact', head: true }).eq('moderation_status', 'pending'),
        CLOUD.client.from('p5x_keywords').select('id', { count: 'exact', head: true }).eq('moderation_status', 'pending')
      ]);
      if (counts.some(r => r.error)) throw counts.find(r => r.error).error;
      pending = counts[0].count || 0;
      pendingKeywords = counts[1].count || 0;
    }
    if (generation !== cloudGeneration) return;
    CLOUD.reports = reports.map(r => parseRecord(r)).filter(Boolean);
    CLOUD.keywords = keywords.map(k => ({
      term: parseKeyword(k.term),
      source: typeof k.source === 'string' ? k.source.slice(0, 100): 'Community keyword'
    })).filter(k => k.term);
    CLOUD.rules = rules.filter(r => typeof r.name === 'string' && typeof r.description === 'string').map(r => ({ name: r.name.slice(0, 200), description: r.description.slice(0, 1000) }));
    CLOUD.tests = tests.filter(t => typeof t.phrase === 'string' && ['blocked', 'passed'].includes(t.result)).map(t => [t.phrase, t.result, t.confound || undefined]);
    CLOUD.loaded = true;
    CLOUD.pending = pending;
    CLOUD.pendingKeywords = pendingKeywords;
    renderReports();
    renderKeywords();
    renderAnalysis();
    renderModelFit();
    cloudReady();
  } catch (err) {
    if (generation !== cloudGeneration) return;
    CLOUD.loaded = false;
    renderReports();
    renderKeywords();
    renderAnalysis();
    renderModelFit();
    cloudReady();
    $('cloud-count').textContent = 'Community database unavailable. Using bundled evidence and local reports.';
  }
}

function validPublicConfig(config) {
  if (!config || typeof config.supabaseUrl !== 'string' || typeof config.publishableKey !== 'string') return false;
  try {
    const u = new URL(config.supabaseUrl);
    return u.protocol === 'https:' && u.hostname.endsWith('.supabase.co') && config.publishableKey.startsWith('sb_publishable_');
  } catch {
    return false;
  }
}

function loadSDK() {
  if (window.supabase?.createClient) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0';
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('SDK unavailable'));
    document.head.append(script);
  });
}

async function initCloud() {
  const config = window.P5X_CONFIG;
  if (!validPublicConfig(config)) {
    $('cloud-count').textContent = 'Online database not configured. Local diagnostics and exports remain available.';
    cloudReady();
    return;
  }
  CLOUD.configured = true;
  cloudReady();
  try {
    await loadSDK();
    CLOUD.client = window.supabase.createClient(config.supabaseUrl, config.publishableKey);
    const { data, error } = await CLOUD.client.auth.getSession();
    if (error) throw error;
    CLOUD.session = data.session;
    cloudReady();
    CLOUD.client.auth.onAuthStateChange((_event, session) => {
      CLOUD.session = session;
      cloudReady();
      setTimeout(() => refreshCloud(), 0);
    });
    await refreshCloud();
  } catch {
    CLOUD.client = null;
    CLOUD.loaded = false;
    cloudReady();
    $('cloud-count').textContent = 'Could not initialize online connection. Local mode available.';
  }
}

function currentFormRecord() {
  return parseRecord({
    phrase: $('phrase').value,
    result: $('result').value,
    platform: $('platform').value,
    language: $('language').value,
    version: $('version').value,
    notes: $('notes').value,
    source: 'Player test'
  });
}
$('auth-button').addEventListener('click', async () => {
  if (!CLOUD.client) return;
  if (CLOUD.session) {
    const { error } = await CLOUD.client.auth.signOut();
    if (error) {
      status('Could not sign out. Please try again.');
      return;
    }
    CLOUD.session = null;
    cloudReady();
    await refreshCloud();
    return;
  }
  $('auth-notice').textContent = '';
  $('auth-dialog').showModal();
  $('auth-email').focus();
});
$('auth-close').addEventListener('click',() => $('auth-dialog').close());
$('github-signin').addEventListener('click', async () => {
  if (!CLOUD.client) return;
  $('github-signin').disabled = true;
  try {
    const { error } = await CLOUD.client.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: window.location.origin + window.location.pathname } });
    if (error) throw error;
  }
  catch {
    $('auth-notice').textContent = 'GitHub sign-in is not available yet. Contact the maintainer or try email if configured.';
  }
  finally {
    $('github-signin').disabled = false;
  }
});
$('auth-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!CLOUD.client) return;
  const button = $('send-link');
  button.disabled = true;
  try {
    const email = $('auth-email').value.trim();
    const { error } = await CLOUD.client.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin + window.location.pathname } });
    if (error) throw error;
    $('auth-notice').textContent = 'Check your inbox for the sign-in link.';
  } catch {
    $('auth-notice').textContent = 'Could not send a sign-in link. Check the email and try again later.';
  }
  finally {
    button.disabled = false;
  }
});
$('refresh-cloud').addEventListener('click', refreshCloud);
$('submit-cloud-report').addEventListener('click', async () => {
  if (!CLOUD.client || !CLOUD.session) return;
  const r = currentFormRecord();
  if (!r) {
    $('save-message').textContent = 'Enter the exact phrase and outcome.';
    return;
  }
  const button = $('submit-cloud-report');
  button.disabled = true;
  try {
    const { error } = await CLOUD.client.from('p5x_reports').insert({
      phrase: r.phrase,
      result: r.result,
      platform: r.platform,
      language: r.language,
      version: r.version,
      notes: r.notes
    });
    if (error) throw error;
    closeReport();
    status('Report submitted to the moderation queue. It becomes public after approval.');
    await refreshCloud();
  } catch {
    $('save-message').textContent = 'Submission failed. Check your connection, sign-in or submission limit; you can also save locally.';
  }
  finally {
    cloudReady();
  }
});
$('submit-cloud-keyword').addEventListener('click', async () => {
  if (!CLOUD.client || !CLOUD.session) return;
  const term = parseKeyword($('keyword-input').value);
  if (!term) {
    $('keyword-notice').textContent = 'Enter a keyword of 1–80 characters.';
    return;
  }
  if (keywordEntries().some(x => x.term === term)) {
    $('keyword-notice').textContent = 'That keyword already exists in the current list.';
    return;
  }
  const button = $('submit-cloud-keyword');
  button.disabled = true;
  try {
    const { error } = await CLOUD.client.from('p5x_keywords').insert({ term });
    if (error) throw error;
    $('keyword-input').value = '';
    $('keyword-notice').textContent = 'Keyword submitted for moderation; not yet public.';
    await refreshCloud();
  } catch {
    $('keyword-notice').textContent = 'Keyword submission failed. Try again later or save locally.';
  }
  finally {
    cloudReady();
  }
});
