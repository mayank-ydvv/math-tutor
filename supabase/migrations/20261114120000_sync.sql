-- Phase 6: cross-device sync. All changes are additive to the spec schema.

-- Strokes and annotations carry their session, so a device subscribes to one session with a
-- single realtime filter (session_id=eq.…) and RLS checks one indexed column.
alter table strokes add column session_id uuid not null references sessions(id) on delete cascade;
alter table annotations add column session_id uuid not null references sessions(id) on delete cascade;
create index on strokes (session_id);
create index on annotations (session_id);

-- Pen colour/size for strokes; how a page was made (blank sheet, PDF page, photo).
alter table strokes add column style jsonb not null default '{}'::jsonb;
alter table pages add column kind text not null default 'blank' check (kind in ('blank', 'pdf', 'photo'));

-- The same text can appear twice on one page (e.g. "x = 2" in two problems), so line_hash
-- can't be unique per page. Lookups still use it.
alter table ocr_lines drop constraint if exists ocr_lines_page_id_line_hash_key;
create index on ocr_lines (page_id, line_hash);

-- Child-table policies can now check the session directly.
create function public.owns_session(sid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.sessions s where s.id = sid and s.user_id = (select auth.uid()));
$$;
revoke all on function public.owns_session(uuid) from public;
grant execute on function public.owns_session(uuid) to authenticated;

drop policy "own strokes" on strokes;
create policy "own strokes" on strokes for all to authenticated
  using (public.owns_session(session_id))
  with check (public.owns_session(session_id) and public.owns_page(page_id));

drop policy "own annotations" on annotations;
create policy "own annotations" on annotations for all to authenticated
  using (public.owns_session(session_id))
  with check (public.owns_session(session_id) and public.owns_page(page_id));

-- Realtime: changes to these tables reach the user's other devices.
alter publication supabase_realtime add table pages, strokes, annotations;

-- Page backgrounds (WebP) live in a private bucket under <user id>/<session id>/<page id>.webp.
insert into storage.buckets (id, name, public) values ('pages', 'pages', false)
on conflict (id) do nothing;

create policy "own page images: read" on storage.objects for select to authenticated
  using (bucket_id = 'pages' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own page images: write" on storage.objects for insert to authenticated
  with check (bucket_id = 'pages' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own page images: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pages' and (storage.foldername(name))[1] = (select auth.uid())::text);
