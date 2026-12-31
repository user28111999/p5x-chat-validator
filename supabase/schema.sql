-- P5X Chat Validator Community v0.7. Run in a NEW Supabase project.
-- Safe to rerun: seed inserts are idempotent and client policies are recreated.
begin;
create schema if not exists p5x_private;
revoke all on schema p5x_private from public, anon, authenticated;

create table if not exists public.p5x_reports (
  id uuid primary key default gen_random_uuid(),
  phrase text not null check (char_length(btrim(phrase)) between 1 and 300 and char_length(phrase) <= 300),
  result text not null check (result in ('blocked','passed')),
  platform text not null default 'Unspecified' check (char_length(platform) <= 40),
  language text not null default 'Unspecified' check (char_length(language) <= 50),
  version text not null default 'Unknown' check (char_length(version) <= 80),
  notes text not null default '' check (char_length(notes) <= 300),
  source text not null default 'Community submission' check (char_length(source) <= 100),
  moderation_status text not null default 'pending' check (moderation_status in ('pending','approved','rejected')),
  submitted_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  seed_key text unique
);
create table if not exists public.p5x_keywords (
  id uuid primary key default gen_random_uuid(),
  term text not null check (char_length(btrim(term)) between 1 and 80 and char_length(term) <= 80 and term = lower(btrim(term))),
  source text not null default 'Community keyword submission' check (char_length(source) <= 100),
  moderation_status text not null default 'pending' check (moderation_status in ('pending','approved','rejected')),
  submitted_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  seed_key text unique
);
create table if not exists public.p5x_matching_rules (
  id text primary key,
  name text not null,
  description text not null,
  parameters jsonb not null default '{}'::jsonb
);
create table if not exists public.p5x_rule_tests (
  id text primary key,
  phrase text not null,
  result text not null check (result in ('blocked','passed')),
  confound text,
  position integer not null
);
create index if not exists p5x_reports_public_idx on public.p5x_reports(moderation_status,id);
create index if not exists p5x_keywords_public_idx on public.p5x_keywords(moderation_status,id);
create index if not exists p5x_reports_user_idx on public.p5x_reports(submitted_by,created_at);
create index if not exists p5x_keywords_user_idx on public.p5x_keywords(submitted_by,created_at);
create unique index if not exists p5x_keywords_approved_term on public.p5x_keywords(term) where moderation_status='approved';
alter table public.p5x_reports enable row level security;
alter table public.p5x_keywords enable row level security;
alter table public.p5x_matching_rules enable row level security;
alter table public.p5x_rule_tests enable row level security;

-- Remove broad default grants; expose only necessary columns and operations.
revoke all on public.p5x_reports, public.p5x_keywords, public.p5x_matching_rules, public.p5x_rule_tests from public, anon, authenticated;
grant select (id,phrase,result,platform,language,version,notes,source,moderation_status,created_at) on public.p5x_reports to anon, authenticated;
grant select (id,term,source,moderation_status,created_at) on public.p5x_keywords to anon, authenticated;
grant insert (phrase,result,platform,language,version,notes) on public.p5x_reports to authenticated;
grant insert (term) on public.p5x_keywords to authenticated;
grant select on public.p5x_matching_rules, public.p5x_rule_tests to anon, authenticated;

drop policy if exists p5x_reports_read on public.p5x_reports;
create policy p5x_reports_read on public.p5x_reports for select to anon, authenticated
  using (moderation_status='approved' or submitted_by=(select auth.uid()));
drop policy if exists p5x_reports_submit on public.p5x_reports;
create policy p5x_reports_submit on public.p5x_reports for insert to authenticated
  with check (submitted_by=(select auth.uid()) and moderation_status='pending' and ((select auth.jwt()) ->> 'is_anonymous') is distinct from 'true');
drop policy if exists p5x_keywords_read on public.p5x_keywords;
create policy p5x_keywords_read on public.p5x_keywords for select to anon, authenticated
  using (moderation_status='approved' or submitted_by=(select auth.uid()));
drop policy if exists p5x_keywords_submit on public.p5x_keywords;
create policy p5x_keywords_submit on public.p5x_keywords for insert to authenticated
  with check (submitted_by=(select auth.uid()) and moderation_status='pending' and ((select auth.jwt()) ->> 'is_anonymous') is distinct from 'true');
drop policy if exists p5x_rules_read on public.p5x_matching_rules;
create policy p5x_rules_read on public.p5x_matching_rules for select to anon, authenticated using (true);
drop policy if exists p5x_tests_read on public.p5x_rule_tests;
create policy p5x_tests_read on public.p5x_rule_tests for select to anon, authenticated using (true);

-- Cross-table rate limit: 8 submissions per minute and 80 per day per auth account.
-- The security-definer trigger is in a private schema, and not callable via the public API.
create or replace function p5x_private.limit_submissions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recent_count bigint;
declare daily_count bigint;
begin
  if new.submitted_by is null then return new; end if;
  if auth.uid() is distinct from new.submitted_by then
    raise exception 'Contributor mismatch.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.submitted_by::text,0));
  select (select count(*) from public.p5x_reports where submitted_by=new.submitted_by and created_at > pg_catalog.now()-interval '1 minute')
       + (select count(*) from public.p5x_keywords where submitted_by=new.submitted_by and created_at > pg_catalog.now()-interval '1 minute') into recent_count;
  select (select count(*) from public.p5x_reports where submitted_by=new.submitted_by and created_at > pg_catalog.now()-interval '1 day')
       + (select count(*) from public.p5x_keywords where submitted_by=new.submitted_by and created_at > pg_catalog.now()-interval '1 day') into daily_count;
  if recent_count >= 8 or daily_count >= 80 then
    raise exception 'Submission rate limit reached. Try again later.';
  end if;
  return new;
end;
$$;
revoke all on function p5x_private.limit_submissions() from public, anon, authenticated;
drop trigger if exists p5x_report_rate_limit on public.p5x_reports;
create trigger p5x_report_rate_limit before insert on public.p5x_reports for each row execute function p5x_private.limit_submissions();
drop trigger if exists p5x_keyword_rate_limit on public.p5x_keywords;
create trigger p5x_keyword_rate_limit before insert on public.p5x_keywords for each row execute function p5x_private.limit_submissions();
-- Seed rows below preserve individual observations and bulk keyword designation separately.
insert into public.p5x_reports (phrase,result,platform,language,version,notes,source,moderation_status,submitted_by,seed_key) values
('Something','blocked','Unspecified','English','Unknown','Reported by the user; cause not verified.','User report','approved',NULL,'report-v07-000'),
('Happened','blocked','Unspecified','English','Unknown','Reported by the user; possible Spanish substring pene (penis). Cause not verified.','User report','approved',NULL,'report-v07-001'),
('Dude got','blocked','Unspecified','English','Unknown','Reported by the user; whitespace-joining hypothesis.','User report','approved',NULL,'report-v07-002'),
('Firecracker','blocked','Unspecified','English','Unknown','Player reported this token while trying to discuss Firecracker Rin (May 2026).','Community report','approved',NULL,'report-v07-003'),
('you''re right, i shouldn''t','blocked','Unspecified','English','Unknown','Reported by the user; triggering fragment remains unknown.','User report','approved',NULL,'report-v07-004'),
('cunt','blocked','Unspecified','English','Unknown','Exact word tested and reported blocked by the user on 19 Dec 2026.','User test','approved',NULL,'report-v07-005'),
('chocolate','blocked','Unspecified','Unspecified','Unknown','User reported exact word blocked; Spanish colloquial drug meaning (hashish) documented by the RAE. Actual filter rationale remains unknown.','User test','approved',NULL,'report-v07-006'),
('choco','passed','Unspecified','Unspecified','Unknown','User independently reported this exact spelling accepted.','User test','approved',NULL,'report-v07-007'),
('chokolate','passed','Unspecified','Unspecified','Unknown','User independently reported this exact spelling accepted.','User test','approved',NULL,'report-v07-008'),
('SEGA','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-009'),
('smegma','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified. Alternative explanation: Possible independent word listing.','User test','approved',NULL,'report-v07-010'),
('see game','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-011'),
('sea glass','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-012'),
('Senegal','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-013'),
('send a game','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-014'),
('seagull','passed','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-015'),
('sugar','passed','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-016'),
('sssssssssseeeeeeggggggeeeeeeeaaaaa','passed','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-017'),
('see green apple','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-018'),
('see green grapes','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified. Alternative explanation: Contains rape, an unverified independent candidate.','User test','approved',NULL,'report-v07-019'),
('segeeeeeeeea','passed','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-020'),
('$egea','blocked','Unspecified','Unspecified','Unknown','SEGA-focused player test, 19 Dec 2026; actual game outcome reported, mechanism unverified.','User test','approved',NULL,'report-v07-021')
on conflict(seed_key) do nothing;
insert into public.p5x_keywords (term,source,moderation_status,submitted_by,seed_key) values
('abortion','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-abortion'),
('advisedsex','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-advisedsex'),
('allergic','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-allergic'),
('anal','Nominated keyword; bulk reported blocked unless individually tested','approved',NULL,'keyword-anal'),
('ass','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-ass'),
('asshole','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-asshole'),
('bedroom','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bedroom'),
('bit','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bit'),
('bitch','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bitch'),
('bite','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bite'),
('bites','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bites'),
('blowjob','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-blowjob'),
('boner','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-boner'),
('bottom','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bottom'),
('brothel','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-brothel'),
('bulging','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-bulging'),
('butt','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-butt'),
('butter','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-butter'),
('camps','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-camps'),
('chocolate','Nominated keyword; bulk reported blocked unless individually tested','approved',NULL,'keyword-chocolate'),
('clitoris','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-clitoris'),
('cock','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cock'),
('cockroach','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cockroach'),
('cocks','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cocks'),
('con','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-con'),
('condoms','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-condoms'),
('convalidan','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-convalidan'),
('crack','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-crack'),
('cracking','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cracking'),
('creepin','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-creepin'),
('cry','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cry'),
('cucks','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cucks'),
('cum','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cum'),
('cumming','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cumming'),
('cunt','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-cunt'),
('deep','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-deep'),
('dego','Nominated keyword; bulk reported blocked unless individually tested','approved',NULL,'keyword-dego'),
('dick','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-dick'),
('drugs','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-drugs'),
('ejaculated','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-ejaculated'),
('ejaculation','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-ejaculation'),
('esperma','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-esperma'),
('facefucked','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-facefucked'),
('feces','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-feces'),
('fistfuck','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-fistfuck'),
('fisting','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-fisting'),
('fleshlight','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-fleshlight'),
('follar','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-follar'),
('foreskin','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-foreskin'),
('fuck','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-fuck'),
('fucked','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-fucked'),
('fucking','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-fucking'),
('funko','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-funko'),
('gay','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-gay'),
('get','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-get'),
('glans','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-glans'),
('glorp','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-glorp'),
('got','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-got'),
('groan','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-groan'),
('hitler','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-hitler'),
('homophobic','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-homophobic'),
('homosexual','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-homosexual'),
('homosexuals','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-homosexuals'),
('hooker','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-hooker'),
('hot','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-hot'),
('inserts','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-inserts'),
('jerk','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-jerk'),
('jerking','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-jerking'),
('judaism','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-judaism'),
('limpiando','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-limpiando'),
('masturbate','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-masturbate'),
('masturbating','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-masturbating'),
('masturbation','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-masturbation'),
('meada','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-meada'),
('meth','Nominated keyword; bulk reported blocked unless individually tested','approved',NULL,'keyword-meth'),
('mierda','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-mierda'),
('moan','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-moan'),
('motherfucking','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-motherfucking'),
('munching','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-munching'),
('naked','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-naked'),
('nambla','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-nambla'),
('necrophilia','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-necrophilia'),
('negra','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-negra'),
('niggers','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-niggers'),
('onlyfans','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-onlyfans'),
('orally','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-orally'),
('orgasm','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-orgasm'),
('pedophilia','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pedophilia'),
('pee','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pee'),
('pene','Nominated keyword; bulk reported blocked unless individually tested','approved',NULL,'keyword-pene'),
('penis','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-penis'),
('piss','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-piss'),
('pollas','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pollas'),
('porn','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-porn'),
('pregnant','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pregnant'),
('pubes','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pubes'),
('pus','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pus'),
('pussy','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-pussy'),
('puta','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-puta'),
('putas','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-putas'),
('rape','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-rape'),
('raped','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-raped'),
('retard','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-retard'),
('salido','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-salido'),
('screamed','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-screamed'),
('sega','Nominated keyword; bulk reported blocked unless individually tested','approved',NULL,'keyword-sega'),
('semen','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-semen'),
('sex','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sex'),
('sexual','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sexual'),
('sexually','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sexually'),
('sexualmente','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sexualmente'),
('shit','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-shit'),
('slave','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-slave'),
('snatched','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-snatched'),
('soaked','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-soaked'),
('sole','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sole'),
('sperm','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sperm'),
('strap','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-strap'),
('stroking','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-stroking'),
('suck','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-suck'),
('sucking','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sucking'),
('sucks','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-sucks'),
('supporting','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-supporting'),
('testicles','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-testicles'),
('the','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-the'),
('then','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-then'),
('they','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-they'),
('torture','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-torture'),
('transplant','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-transplant'),
('urethral','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-urethral'),
('vagina','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-vagina'),
('vaginayou','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-vaginayou'),
('verga','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-verga'),
('vibrator','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-vibrator'),
('virgin','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-virgin'),
('xvideos','Reference file; bulk reported blocked, not individually tested','approved',NULL,'keyword-xvideos')
on conflict(seed_key) do nothing;
insert into public.p5x_matching_rules (id,name,description,parameters) values
('literal','Literal substring','Literal SEGA matching; comparative model only.','{"type": "literal"}'),
('gap5','Five-character gap','Symmetric bounded gap; original model.','{"max_gaps": [5, 5, 5]}'),
('gap6','Six-character gap','Symmetric bounded gap; original model.','{"max_gaps": [6, 6, 6]}'),
('gap665','Provisional independent lengths','Current detection hypothesis: 6 / 6 / 5; only the last gap has peer support.','{"max_gaps": [6, 6, 5]}'),
('exclusions','Provisional gap character classes','Clarified 31 Dec 2026: A-Z means the entire alphabet in gap 1, S excluded in gap 2, S and E excluded in gap 3. Separate unverified comparator; whitespace and punctuation handling unresolved.','{"max_gaps": [6, 6, 5], "allow": ["a-z", null, null], "exclude": [null, "s", "se"]}'),
('peer','Second-player aggregate evidence','Peer reported one through five E insertions still blocked in G-to-A gap; six accepted. Other gap rules and weighting remain unresolved.','{"aggregate_observation": true}')
on conflict(id) do nothing;
insert into public.p5x_rule_tests (id,phrase,result,confound,position) values
('trial-00','SEGA','blocked',NULL,0),
('trial-01','smegma','blocked','Possible independent word listing',1),
('trial-02','see game','blocked',NULL,2),
('trial-03','sea glass','blocked',NULL,3),
('trial-04','Senegal','blocked',NULL,4),
('trial-05','send a game','blocked',NULL,5),
('trial-06','seagull','passed',NULL,6),
('trial-07','sugar','passed',NULL,7),
('trial-08','sssssssssseeeeeeggggggeeeeeeeaaaaa','passed',NULL,8),
('trial-09','see green apple','blocked',NULL,9),
('trial-10','see green grapes','blocked','Contains rape, an unverified independent candidate',10),
('trial-11','segeeeeeeeea','passed',NULL,11),
('trial-12','$egea','blocked',NULL,12)
on conflict(id) do nothing;
commit;
