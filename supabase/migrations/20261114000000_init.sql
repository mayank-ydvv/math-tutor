-- Initial schema for the AI Math Tutor (spec §6) plus row-level security.
-- All positions (strokes.points, ocr_lines.bbox, annotation payloads) are page coords 0-1000.

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  roast_level smallint not null default 0 check (roast_level between 0 and 3),
  created_at timestamptz not null default now()
);
create index on sessions (user_id, created_at);

create table pages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  background_url text,
  width int not null, height int not null,
  created_at timestamptz not null default now()
);
create index on pages (session_id);

create table strokes (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references pages(id) on delete cascade,
  points jsonb not null,               -- [[x,y,pressure],...] in page coords (0–1000)
  created_at timestamptz not null default now()
);
create index on strokes (page_id, created_at);

create table ocr_lines (
  id text not null,                    -- "L1", "L2", ... stable per page
  page_id uuid not null references pages(id) on delete cascade,
  line_hash text not null,
  latex text not null,
  bbox int[4] not null check (array_length(bbox, 1) = 4),  -- page coords; Postgres ignores [4], so check it
  parsed_ok boolean not null default false,
  primary key (page_id, id),
  unique (page_id, line_hash)
);

create table annotations (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references pages(id) on delete cascade,
  kind text not null check (kind in ('mistake','handwriting','graph','highlight')),
  line_id text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index on annotations (page_id, created_at);

-- ---------------------------------------------------------------------------
-- Row-level security: a user reaches only rows under their own sessions.
-- `owns_page` is security definer so child-table policies do one indexed
-- lookup (pages pk -> sessions pk) instead of re-running RLS on each join.
-- ---------------------------------------------------------------------------

create function public.owns_page(pid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.pages p
    join public.sessions s on s.id = p.session_id
    where p.id = pid and s.user_id = (select auth.uid())
  );
$$;
revoke all on function public.owns_page(uuid) from public;
grant execute on function public.owns_page(uuid) to authenticated;

alter table sessions enable row level security;
alter table pages enable row level security;
alter table strokes enable row level security;
alter table ocr_lines enable row level security;
alter table annotations enable row level security;

create policy "own sessions" on sessions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "own pages" on pages for all to authenticated
  using (exists (select 1 from sessions s where s.id = session_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from sessions s where s.id = session_id and s.user_id = (select auth.uid())));

create policy "own strokes" on strokes for all to authenticated
  using (public.owns_page(page_id)) with check (public.owns_page(page_id));

create policy "own ocr lines" on ocr_lines for all to authenticated
  using (public.owns_page(page_id)) with check (public.owns_page(page_id));

create policy "own annotations" on annotations for all to authenticated
  using (public.owns_page(page_id)) with check (public.owns_page(page_id));
