-- =====================================================================
-- MAXI Plateforme — schéma Supabase
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

-- ---------- Réglages ----------
create or replace function public.app_domain() returns text language sql immutable set search_path = '' as $$ select 'maxi.com' $$;
create or replace function public.app_quota() returns bigint language sql immutable set search_path = '' as $$ select 1073741824::bigint $$; -- 1 Go

-- ---------- Tables ----------
create table if not exists public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  nom text not null, prenom text not null, email text unique not null,
  service text not null default '', fonction text not null default '',
  role text not null default 'user' check (role in ('user','admin')),
  active boolean not null default true,
  must_change boolean not null default true,
  created_at timestamptz not null default now());

create table if not exists public.messages(
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id),
  subject text not null, body text not null default '',
  priority smallint not null default 0 check (priority between 0 and 2),
  size bigint not null default 0,
  reply_to bigint,
  created_at timestamptz not null default now());

create table if not exists public.recipients(
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('to','cc')),
  primary key(message_id, user_id));

create table if not exists public.attachments(
  id bigint generated always as identity primary key,
  message_id bigint not null references public.messages(id) on delete cascade,
  filename text not null, mime text, size bigint not null, path text not null);

create table if not exists public.mailbox(
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id),
  message_id bigint not null references public.messages(id) on delete cascade,
  folder text not null check (folder in ('inbox','sent','trash')),
  prev_folder text, is_read boolean not null default false, deleted_at timestamptz);

create index if not exists ix_mailbox_user on public.mailbox(user_id, folder);
create index if not exists ix_mailbox_msg on public.mailbox(message_id);
create index if not exists ix_rec_msg on public.recipients(message_id);
create index if not exists ix_rec_user on public.recipients(user_id);
create index if not exists ix_att_msg on public.attachments(message_id);
create index if not exists ix_att_path on public.attachments(path);
create index if not exists ix_msg_sender on public.messages(sender_id);

-- ---------- Aides ----------
create or replace function public.is_active() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and active) $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and active and role = 'admin') $$;
create or replace function public.slugify(t text) returns text language sql immutable set search_path = '' as $$
  select trim(both '-' from regexp_replace(lower(translate(trim(t),
    'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÇçÑñÿŸ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnyY')), '[^a-z0-9]+', '-', 'g')) $$;
create or replace function public.my_usage() returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(m.size),0)::bigint from public.mailbox b join public.messages m on m.id = b.message_id where b.user_id = auth.uid() $$;

-- Bloque toute inscription hors de la fonction admin_create_user
create or replace function public.block_signup() returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('maxi.allow_create', true), '') <> 'on' then
    raise exception 'Inscription désactivée : les comptes sont créés par l''administrateur.';
  end if;
  return new;
end $$;
drop trigger if exists maxi_block_signup on auth.users;
create trigger maxi_block_signup before insert on auth.users for each row execute function public.block_signup();

-- ---------- Sécurité (RLS) ----------
alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.recipients enable row level security;
alter table public.attachments enable row level security;
alter table public.mailbox enable row level security;

drop policy if exists p_profiles_read on public.profiles;
create policy p_profiles_read on public.profiles for select to authenticated using (public.is_active());
drop policy if exists p_mailbox_read on public.mailbox;
create policy p_mailbox_read on public.mailbox for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists p_messages_read on public.messages;
create policy p_messages_read on public.messages for select to authenticated
  using (exists(select 1 from public.mailbox b where b.message_id = messages.id and b.user_id = (select auth.uid())));
drop policy if exists p_recipients_read on public.recipients;
create policy p_recipients_read on public.recipients for select to authenticated
  using (exists(select 1 from public.mailbox b where b.message_id = recipients.message_id and b.user_id = (select auth.uid())));
drop policy if exists p_attachments_read on public.attachments;
create policy p_attachments_read on public.attachments for select to authenticated
  using (exists(select 1 from public.mailbox b where b.message_id = attachments.message_id and b.user_id = (select auth.uid())));

revoke all on public.profiles, public.messages, public.recipients, public.attachments, public.mailbox from anon, authenticated;
grant select on public.profiles, public.messages, public.recipients, public.attachments, public.mailbox to authenticated;

-- ---------- Purge des messages sans boîte (renvoie les fichiers à effacer du stockage) ----------
create or replace function public.purge_orphans() returns text[] language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  select coalesce(array_agg(distinct a.path), '{}') into v_paths
    from public.attachments a
   where not exists(select 1 from public.mailbox b where b.message_id = a.message_id);
  delete from public.messages m where not exists(select 1 from public.mailbox b where b.message_id = m.id);
  select coalesce(array_agg(p), '{}') into v_paths
    from unnest(v_paths) p where not exists(select 1 from public.attachments a where a.path = p);
  return v_paths;
end $$;

-- ---------- Administration des comptes ----------
create or replace function public.admin_create_user(p_nom text, p_prenom text, p_service text, p_fonction text, p_password text, p_role text default 'user')
returns json language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_base text; v_email text; i int := 2;
begin
  if not public.is_admin() then raise exception 'Réservé à l''administrateur.'; end if;
  if coalesce(trim(p_nom),'') = '' or coalesce(trim(p_prenom),'') = '' then raise exception 'Nom et prénom obligatoires.'; end if;
  if length(coalesce(p_password,'')) < 8 then raise exception 'Mot de passe provisoire : 8 caractères minimum.'; end if;
  v_base := public.slugify(p_nom) || '.' || public.slugify(p_prenom);
  v_email := v_base || '@' || public.app_domain();
  while exists(select 1 from auth.users where email = v_email) loop
    v_email := v_base || i || '@' || public.app_domain(); i := i + 1;
  end loop;
  perform set_config('maxi.allow_create', 'on', true);
  insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
      extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities(id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
      jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  perform set_config('maxi.allow_create', 'off', true);
  insert into public.profiles(id, nom, prenom, email, service, fonction, role)
    values (v_id, upper(trim(p_nom)), initcap(trim(p_prenom)), v_email, coalesce(p_service,''), coalesce(p_fonction,''),
            case when p_role = 'admin' then 'admin' else 'user' end);
  return json_build_object('id', v_id, 'email', v_email, 'nom', upper(trim(p_nom)), 'prenom', initcap(trim(p_prenom)));
end $$;

create or replace function public.admin_update_user(p_id uuid, p_service text, p_fonction text, p_role text, p_active boolean, p_password text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Réservé à l''administrateur.'; end if;
  if p_id = auth.uid() and (p_active = false or p_role <> 'admin') then raise exception 'Vous ne pouvez pas retirer vos propres droits.'; end if;
  update public.profiles set service = coalesce(p_service, service), fonction = coalesce(p_fonction, fonction),
    role = case when p_role in ('user','admin') then p_role else role end, active = coalesce(p_active, active)
   where id = p_id;
  if not found then raise exception 'Utilisateur introuvable.'; end if;
  update auth.users set banned_until = case when p_active = false then 'infinity'::timestamptz else null end where id = p_id;
  if p_password is not null and p_password <> '' then
    if length(p_password) < 8 then raise exception 'Mot de passe : 8 caractères minimum.'; end if;
    update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_id;
    update public.profiles set must_change = true where id = p_id;
  end if;
  if p_active = false or coalesce(p_password,'') <> '' then
    delete from auth.sessions where user_id = p_id;
  end if;
end $$;

create or replace function public.admin_users() returns table(id uuid, nom text, prenom text, email text, service text, fonction text, role text, active boolean, created_at timestamptz, usage bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Réservé à l''administrateur.'; end if;
  return query select p.id, p.nom, p.prenom, p.email, p.service, p.fonction, p.role, p.active, p.created_at,
    (select coalesce(sum(m.size),0)::bigint from public.mailbox b join public.messages m on m.id = b.message_id where b.user_id = p.id)
    from public.profiles p order by p.nom, p.prenom;
end $$;

create or replace function public.password_changed() returns void language sql security definer set search_path = '' as $$
  update public.profiles set must_change = false where id = auth.uid() $$;

-- ---------- Messagerie ----------
create or replace function public.my_quota() returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('used', u, 'quota', public.app_quota(), 'percent', round(u * 1000.0 / public.app_quota()) / 10, 'full', u >= public.app_quota())
  from (select public.my_usage() as u) x $$;

create or replace function public.mail_counts() returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'unread', count(*) filter (where b.folder = 'inbox' and not b.is_read),
    'urgent', count(*) filter (where b.folder = 'inbox' and not b.is_read and m.priority > 0),
    'trash',  count(*) filter (where b.folder = 'trash'),
    'quota',  public.my_quota())
  from public.mailbox b join public.messages m on m.id = b.message_id where b.user_id = auth.uid() $$;

create or replace function public.send_message(p_to uuid[], p_cc uuid[], p_subject text, p_body text, p_priority int,
  p_attachments jsonb default '[]', p_reply_to bigint default null, p_forward_from bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_id bigint; v_size bigint; v_fwd_size bigint := 0; v_to uuid[]; v_cc uuid[]; a jsonb;
begin
  if not public.is_active() then raise exception 'Compte inactif.'; end if;
  if coalesce(trim(p_subject),'') = '' then raise exception 'L''objet est obligatoire.'; end if;
  select coalesce(array_agg(distinct x), '{}') into v_to from unnest(p_to) x where exists(select 1 from public.profiles where id = x and active);
  select coalesce(array_agg(distinct x), '{}') into v_cc from unnest(p_cc) x where exists(select 1 from public.profiles where id = x and active) and not x = any(v_to);
  if cardinality(v_to) = 0 then raise exception 'Choisissez au moins un destinataire.'; end if;
  for a in select * from jsonb_array_elements(coalesce(p_attachments,'[]')) loop
    if (a->>'path') not like v_me::text || '/%' then raise exception 'Pièce jointe invalide.'; end if;
  end loop;
  if p_forward_from is not null and exists(select 1 from public.mailbox where user_id = v_me and message_id = p_forward_from) then
    select coalesce(sum(size),0) into v_fwd_size from public.attachments where message_id = p_forward_from;
  else p_forward_from := null; end if;
  v_size := octet_length(coalesce(p_body,'')) + octet_length(p_subject) + v_fwd_size
          + coalesce((select sum((x->>'size')::bigint) from jsonb_array_elements(coalesce(p_attachments,'[]')) x), 0);
  if public.my_usage() + v_size > public.app_quota() then raise exception 'QUOTA_FULL'; end if;

  insert into public.messages(sender_id, subject, body, priority, size, reply_to)
    values (v_me, trim(p_subject), coalesce(p_body,''), greatest(0, least(2, coalesce(p_priority,0))), v_size, p_reply_to) returning id into v_id;
  insert into public.recipients select v_id, x, 'to' from unnest(v_to) x;
  insert into public.recipients select v_id, x, 'cc' from unnest(v_cc) x;
  insert into public.attachments(message_id, filename, mime, size, path)
    select v_id, x->>'filename', x->>'mime', (x->>'size')::bigint, x->>'path' from jsonb_array_elements(coalesce(p_attachments,'[]')) x;
  if p_forward_from is not null then
    insert into public.attachments(message_id, filename, mime, size, path)
      select v_id, filename, mime, size, path from public.attachments where message_id = p_forward_from;
  end if;
  insert into public.mailbox(user_id, message_id, folder, is_read) values (v_me, v_id, 'sent', true);
  insert into public.mailbox(user_id, message_id, folder, is_read)
    select x, v_id, 'inbox', false from unnest(v_to || v_cc) x where x <> v_me;
  return v_id;
end $$;

create or replace function public.mail_list(p_folder text, p_q text default null)
returns table(box_id bigint, message_id bigint, folder text, is_read boolean, priority smallint, subject text, created_at timestamptz,
  snippet text, s_nom text, s_prenom text, s_email text, n_att int, to_names text)
language sql stable security definer set search_path = '' as $$
  select b.id, m.id, b.folder, b.is_read, m.priority, m.subject, m.created_at,
    left(regexp_replace(regexp_replace(replace(m.body, '&nbsp;', ' '), '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g'), 180),
    u.nom, u.prenom, u.email,
    (select count(*)::int from public.attachments a where a.message_id = m.id),
    (select string_agg(x.prenom || ' ' || x.nom, ', ') from public.recipients r join public.profiles x on x.id = r.user_id where r.message_id = m.id and r.kind = 'to')
  from public.mailbox b join public.messages m on m.id = b.message_id join public.profiles u on u.id = m.sender_id
  where b.user_id = auth.uid()
    and case p_folder when 'urgent' then b.folder = 'inbox' and m.priority > 0
                      when 'unread' then b.folder = 'inbox' and not b.is_read
                      else b.folder = p_folder end
    and (coalesce(p_q,'') = '' or m.subject ilike '%' || p_q || '%' or m.body ilike '%' || p_q || '%'
         or u.nom ilike '%' || p_q || '%' or u.prenom ilike '%' || p_q || '%')
  order by m.created_at desc, m.id desc limit 500 $$;

create or replace function public.mail_get(p_box bigint) returns json language plpgsql security definer set search_path = '' as $$
declare r json; v_msg bigint;
begin
  select message_id into v_msg from public.mailbox where id = p_box and user_id = auth.uid();
  if v_msg is null then raise exception 'Message introuvable.'; end if;
  update public.mailbox set is_read = true where id = p_box and not is_read;
  select json_build_object('box_id', b.id, 'id', m.id, 'folder', b.folder, 'subject', m.subject, 'body', m.body, 'priority', m.priority,
    'created_at', m.created_at, 'sender_id', m.sender_id, 's_nom', u.nom, 's_prenom', u.prenom, 's_email', u.email,
    'to', coalesce((select json_agg(json_build_object('id', x.id, 'nom', x.nom, 'prenom', x.prenom, 'email', x.email)) from public.recipients rc join public.profiles x on x.id = rc.user_id where rc.message_id = m.id and rc.kind = 'to'), '[]'),
    'cc', coalesce((select json_agg(json_build_object('id', x.id, 'nom', x.nom, 'prenom', x.prenom, 'email', x.email)) from public.recipients rc join public.profiles x on x.id = rc.user_id where rc.message_id = m.id and rc.kind = 'cc'), '[]'),
    'attachments', coalesce((select json_agg(json_build_object('id', a.id, 'filename', a.filename, 'mime', a.mime, 'size', a.size, 'path', a.path) order by a.id) from public.attachments a where a.message_id = m.id), '[]'))
  into r from public.mailbox b join public.messages m on m.id = b.message_id join public.profiles u on u.id = m.sender_id where b.id = p_box;
  return r;
end $$;

create or replace function public.mail_brief(p_message bigint) returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('id', m.id, 'subject', m.subject, 'priority', m.priority, 'from', u.prenom || ' ' || u.nom)
  from public.messages m join public.profiles u on u.id = m.sender_id
  where m.id = p_message and exists(select 1 from public.mailbox b where b.message_id = m.id and b.user_id = auth.uid()) $$;

create or replace function public.mail_action(p_ids bigint[], p_action text) returns text[] language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'read' then update public.mailbox set is_read = true where user_id = auth.uid() and id = any(p_ids);
  elsif p_action = 'unread' then update public.mailbox set is_read = false where user_id = auth.uid() and id = any(p_ids);
  elsif p_action = 'trash' then update public.mailbox set prev_folder = folder, folder = 'trash', deleted_at = now() where user_id = auth.uid() and id = any(p_ids) and folder <> 'trash';
  elsif p_action = 'restore' then update public.mailbox set folder = coalesce(prev_folder, 'inbox'), prev_folder = null, deleted_at = null where user_id = auth.uid() and id = any(p_ids) and folder = 'trash';
  elsif p_action = 'delete' then delete from public.mailbox where user_id = auth.uid() and id = any(p_ids) and folder = 'trash'; return public.purge_orphans();
  elsif p_action = 'empty' then delete from public.mailbox where user_id = auth.uid() and folder = 'trash'; return public.purge_orphans();
  else raise exception 'Action inconnue'; end if;
  return '{}';
end $$;

-- ---------- Archivage ----------
create or replace function public.archive_export() returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('box_id', b.id, 'folder', b.folder, 'id', m.id, 'subject', m.subject, 'body', m.body,
    'priority', m.priority, 'created_at', m.created_at, 's_nom', u.nom, 's_prenom', u.prenom, 's_email', u.email,
    'to', coalesce((select json_agg(x.prenom || ' ' || x.nom || ' <' || x.email || '>') from public.recipients rc join public.profiles x on x.id = rc.user_id where rc.message_id = m.id and rc.kind = 'to'), '[]'),
    'cc', coalesce((select json_agg(x.prenom || ' ' || x.nom || ' <' || x.email || '>') from public.recipients rc join public.profiles x on x.id = rc.user_id where rc.message_id = m.id and rc.kind = 'cc'), '[]'),
    'attachments', coalesce((select json_agg(json_build_object('filename', a.filename, 'path', a.path, 'size', a.size)) from public.attachments a where a.message_id = m.id), '[]')
  ) order by m.created_at), '[]')
  from public.mailbox b join public.messages m on m.id = b.message_id join public.profiles u on u.id = m.sender_id where b.user_id = auth.uid() $$;

create or replace function public.archive_finish(p_ids bigint[]) returns text[] language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mailbox where user_id = auth.uid() and id = any(p_ids);
  return public.purge_orphans();
end $$;

-- ---------- Stockage des pièces jointes ----------
insert into storage.buckets(id, name, public, file_size_limit)
  values ('attachments', 'attachments', false, 26214400)
  on conflict (id) do update set file_size_limit = excluded.file_size_limit, public = false;

create or replace function public.can_read_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.attachments a join public.mailbox b on b.message_id = a.message_id where a.path = p_name and b.user_id = auth.uid()) $$;
create or replace function public.file_in_use(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.attachments a where a.path = p_name) $$;

drop policy if exists maxi_att_insert on storage.objects;
create policy maxi_att_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.is_active() and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists maxi_att_select on storage.objects;
create policy maxi_att_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.can_read_file(name) or not public.file_in_use(name)));
drop policy if exists maxi_att_delete on storage.objects;
create policy maxi_att_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and not public.file_in_use(name));

-- ---------- Droits d'exécution ----------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.purge_orphans() from authenticated;
revoke execute on function public.block_signup() from authenticated;

-- ---------- Temps réel (notifications) ----------
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'mailbox') then
    alter publication supabase_realtime add table public.mailbox;
  end if;
end $$;

-- =====================================================================
-- v1.0.1 : le premier administrateur est créé dans le logiciel
-- (voir migration maxi_admin_setup_in_app : create_account, admin_create_user,
--  setup_needed, setup_admin — appliquée sur le projet maxi-plateforme)
-- =====================================================================
-- v1.1.0 : multi-sociétés (migrations multi_societes + fix_register_company) :
--   table companies(name, domain unique, quota_bytes), profiles.company_id,
--   my_company(), register_company(...) appelable sans compte, isolation par société
--   (profils, envoi de mails, administration).
-- =====================================================================
-- v1.1.1 : sécurité (migrations secure_attachment_storage,
--   suspended_users_lose_mail_access, move_purge_helpers_to_private_schema)
--   1) Pièces jointes : un utilisateur ne peut plus lire ni effacer les fichiers
--      d'un autre qui ne sont pas (encore) joints à un message. Seul celui qui a
--      vidé le dernier exemplaire d'un message peut effacer ses fichiers orphelins.
--   2) Un compte désactivé ne lit plus aucun mail, même avec un jeton encore valide.
-- =====================================================================
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create table if not exists private.purge_queue (
  path text primary key,
  user_id uuid not null,
  queued_at timestamptz not null default now()
);
alter table private.purge_queue enable row level security;
revoke all on private.purge_queue from anon, authenticated;

create or replace function private.can_purge_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from private.purge_queue q where q.path = p_name and q.user_id = auth.uid())
     and not exists(select 1 from public.attachments a where a.path = p_name) $$;
revoke execute on function private.can_purge_file(text) from public, anon;
grant execute on function private.can_purge_file(text) to authenticated;

create or replace function public.purge_orphans() returns text[] language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  select coalesce(array_agg(distinct a.path), '{}') into v_paths from public.attachments a
   where not exists(select 1 from public.mailbox b where b.message_id = a.message_id);
  delete from public.messages m where not exists(select 1 from public.mailbox b where b.message_id = m.id);
  select coalesce(array_agg(p), '{}') into v_paths from unnest(v_paths) p where not exists(select 1 from public.attachments a where a.path = p);
  delete from private.purge_queue where queued_at < now() - interval '1 day';
  if auth.uid() is not null then
    insert into private.purge_queue(path, user_id) select p, auth.uid() from unnest(v_paths) p
      on conflict (path) do update set user_id = excluded.user_id, queued_at = now();
  end if;
  return v_paths;
end $$;
revoke execute on function public.purge_orphans() from public, anon, authenticated;

drop policy if exists maxi_att_select on storage.objects;
create policy maxi_att_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and ((storage.foldername(name))[1] = (select auth.uid())::text
         or public.can_read_file(name) or private.can_purge_file(name)));
drop policy if exists maxi_att_delete on storage.objects;
create policy maxi_att_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and not public.file_in_use(name)
         and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_purge_file(name)));

alter policy p_mailbox_read on public.mailbox
  using (user_id = (select auth.uid()) and (select public.is_active()));
alter policy p_messages_read on public.messages
  using ((select public.is_active()) and exists (select 1 from public.mailbox b where b.message_id = messages.id and b.user_id = (select auth.uid())));
alter policy p_recipients_read on public.recipients
  using ((select public.is_active()) and exists (select 1 from public.mailbox b where b.message_id = recipients.message_id and b.user_id = (select auth.uid())));
alter policy p_attachments_read on public.attachments
  using ((select public.is_active()) and exists (select 1 from public.mailbox b where b.message_id = attachments.message_id and b.user_id = (select auth.uid())));

create or replace function public.can_read_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active() and exists(select 1 from public.attachments a join public.mailbox b on b.message_id = a.message_id where a.path = p_name and b.user_id = auth.uid()) $$;
-- mail_list, mail_get, mail_brief, archive_export : même définition qu'avant,
-- avec « and public.is_active() » ajouté au filtre (mail_get refuse « Compte inactif. »).
-- v1.1.2 : inscription publique d'une société fermée (migration close_public_company_signup).
--   Pour la rouvrir : grant execute on function public.register_company(text, text, text, text, text, text) to anon, authenticated;
revoke execute on function public.register_company(text, text, text, text, text, text) from public, anon, authenticated;
