# P5X Chat Validator — community edition (v0.7)

Unofficial community diagnostic for innocent-message censorship in Persona 5: The Phantom X. This public version preserves player-reported outcomes, inferred keyword candidates, evidence comparisons and local diagnostics, but **does not contain the original reference corpus**, generate obfuscated messages, connect to the game, or guarantee a phrase will pass.

## Architecture

- **GitHub Pages**: static markup, an external stylesheet, separate JavaScript files, and public `config.js`.
- **Supabase Postgres & Auth**: shared approved player reports, keywords, rule notes and rule trials.
- **Offline fallback**: bundled evidence and local reports remain usable if the database is unconfigured or unavailable. Local reports are not automatically uploaded.
- **Review queue**: authenticated contributors explicitly submit pending reports/keywords. Visitors see approved records only. Curators review pending rows via Supabase Dashboard.

## Source layout

```text
index.html             Page markup and dialogs
css/styles.css         Layout, component styling and responsive rules
config.js              Public Supabase connection settings
js/data.js             Built-in evidence, keywords and hypotheses
js/matcher.js          Normalization, regex matching and model scoring
js/storage.js          Local persistence, report/keyword state and validation
js/ui.js               Rendering and dialog helpers
js/cloud.js            Supabase data sync, auth and online submissions
js/app.js              Local interactions, import/export and startup
supabase/schema.sql    Database schema, policies and seed data
tests/load-app.cjs     Browser-order script loader for Node tests
test.cjs               Local validator regression tests
test-online.cjs        Simulated cloud integration tests
```

The scripts load in the order listed in `index.html`. They are classic browser scripts rather than ES modules so the folder still works when opened directly from disk. No bundler or build step is required.

## Deployment

1. Create a new free Supabase project. Run `supabase/schema.sql` once in SQL Editor (idempotent seed). This creates the four tables, RLS/grants, submission throttling and the existing evidence.
2. In the Supabase project's Data API settings enable the API and ensure the `public` schema is exposed. SQL grants restrict accessible operations even when the schema is exposed.
3. Put the **project URL** and modern **publishable** key (`sb_publishable_…`) in `config.js`. This is intentionally public configuration; never put the secret key, service-role key, database password or OAuth client secret in GitHub or the frontend.
4. Push this folder to the GitHub repository root. Under Settings → Pages, Deploy from a branch → select the default branch and `/ (root)`.
5. Set the Supabase Auth Site URL and permitted Redirect URLs to the actual GitHub Pages URL, including its trailing slash and `index.html` URL if used.
6. Configure at least one sign-in provider:
   - **Recommended:** GitHub OAuth. Create a GitHub OAuth App under Settings → Developer settings. Set its homepage to the Pages URL and callback to the Supabase dashboard's displayed callback URL. Configure the Client ID and secret directly in Supabase Auth → Providers → GitHub. Do not commit the secret. Official guide: https://supabase.com/docs/guides/auth/social-sign-in/auth-github.
   - Optional passwordless email: configure a custom SMTP provider or email hook in Supabase before inviting players; the default SMTP service only sends to the project's organization team members. https://supabase.com/docs/guides/auth/auth-smtp
7. Open the deployed site. Confirm public data loads without login. Sign in, submit a test report, and verify it is pending and not visible to signed-out visitors. Approve only that test after verification.

## Review and public data

Open Supabase Table Editor, filter `p5x_reports` or `p5x_keywords` to `moderation_status = pending`, examine the record, and set it to `approved` or `rejected`. Public approval can expose submitted text; do not approve personal information or abusive/off-topic messages. Duplicate approved keyword terms are prevented by a unique index.

Example read-only queue query (SQL Editor, administrator only):

```sql
select id, phrase, result, notes, created_at
from public.p5x_reports
where moderation_status = 'pending'
order by created_at;
```

No approval powers or contributor IDs are exposed to ordinary users. Authenticated users may submit pending rows only; they cannot update or delete existing data, nominate themselves as another user, or set approval status. An internal trigger limits each account to eight submissions per minute and eighty per day. Email addresses are handled by Supabase Auth, not exposed by the report tables.

## Evidence

- 22 individually reported outcomes (including accepted controls), 136 reference/nominated keywords, 13 SEGA-focused trials.
- The keyword list is marked Reported blocked in bulk at the user's request; a bulk designation is not an individual test.
- Maximum gap hypotheses are provisional: 6 / 6 / 5 and 5 / 5 / 5 fit 12 of 13 original trials. The G→A five-character limit has peer support.
- On 31 Dec 2026, the tester clarified the first gap permits A–Z (the entire alphabet), not that A and Z are excluded. The experimental comparator allows letters in the first gap, excludes S in the second, and excludes S/E in the third, using the provisional 6 / 6 / 5 limits. With normal non-compacted matching it fits 10 of 13 original trials (9 of 11 without confounds). Whitespace and punctuation handling remain unresolved. The primary detector remains the better-fitting bounded-gap model.
- Matching rules and rule trials are publicly readable and maintained by the curator. The app does not execute remotely supplied regular expressions. New report submissions are separate from controlled trials; add curated tests to the rule-test table after reviewing them.
- No raw reference sentences or game assets are included in this public release.

## Local verification

Run:

```sh
node test.cjs
node test-online.cjs
```

The latter simulates the Supabase client, confirms public synchronization, submission payloads, sign-in/sign-out, and offline behavior. Live DB and RLS verification are also necessary after deploying the schema.

Not affiliated with ATLUS, SEGA, or the game developers.
