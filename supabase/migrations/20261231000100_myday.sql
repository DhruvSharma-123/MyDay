-- Each task (including a deleted task's tombstone) and profile has its own
-- version. The client never has service credentials or access to other users.
create table public.myday_records (
  user_id uuid not null references auth.users on delete cascade,
  record_id text not null check (length(record_id) between 1 and 170),
  payload jsonb not null,
  version timestamptz not null,
  primary key (user_id, record_id),
  check (jsonb_typeof(payload) = 'object'),
  check ((record_id = 'profile' and payload ? 'notifications')
    or (payload ? 'id' and record_id = ('task:' || (payload ->> 'id'))))
);
alter table public.myday_records enable row level security;
revoke all on public.myday_records from anon, authenticated;
grant select, insert, update on public.myday_records to authenticated;
create policy own_records on public.myday_records for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.myday_merge(owner uuid, patches jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or owner is distinct from auth.uid() then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  insert into public.myday_records (user_id, record_id, payload, version)
    select owner, changes.record_id, changes.payload, (changes.payload->>'updatedAt')::timestamptz
    from jsonb_to_recordset(patches) as changes(record_id text, payload jsonb)
    order by changes.record_id
  on conflict (user_id, record_id) do update
    set payload = excluded.payload, version = excluded.version
    where public.myday_records.version < excluded.version;
end
$$;
revoke all on function public.myday_merge(uuid, jsonb) from public, anon;
grant execute on function public.myday_merge(uuid, jsonb) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit)
values ('myday-attachments', 'myday-attachments', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- Private immutable objects, keyed by authenticated user ID and opaque file ID.
create policy read_myday_files on storage.objects for select to authenticated
  using (bucket_id = 'myday-attachments' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy insert_myday_files on storage.objects for insert to authenticated
  with check (bucket_id = 'myday-attachments' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy delete_myday_files on storage.objects for delete to authenticated
  using (bucket_id = 'myday-attachments' and (storage.foldername(name))[1] = (select auth.uid()::text));

create table public.myday_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  endpoint text not null check (length(endpoint) between 20 and 2048 and endpoint like 'https://%'),
  keys jsonb not null check (jsonb_typeof(keys) = 'object' and keys ?& array['auth','p256dh']),
  unique (user_id, endpoint)
);
alter table public.myday_devices enable row level security;
revoke all on public.myday_devices from anon, authenticated;
grant select, insert, update, delete on public.myday_devices to authenticated;
create policy own_devices on public.myday_devices for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table public.myday_deliveries (
  device_id uuid not null references public.myday_devices on delete cascade,
  event_key text not null,
  claimed_at timestamptz not null default now(),
  primary key(device_id, event_key)
);
create index myday_expiry on public.myday_deliveries(claimed_at);
alter table public.myday_deliveries enable row level security;
revoke all on public.myday_deliveries from public, anon, authenticated;
grant select, insert, delete on public.myday_deliveries to service_role;
grant select, delete on public.myday_devices to service_role;
grant select on public.myday_records to service_role;

-- The dispatcher receives only scheduling fields, never notes or files.
create function public.myday_recipients()
returns table (user_id uuid, settings jsonb, devices jsonb, tasks jsonb)
language sql stable security invoker set search_path = '' as $$
  select profile.user_id, profile.payload->'notifications',
    (select jsonb_agg(jsonb_build_object('id',d.id,'endpoint',d.endpoint,'keys',d.keys))
      from public.myday_devices d where d.user_id = profile.user_id),
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',t.payload->>'id', 'title',case when t.payload->>'completedAt' is null and
        t.payload->>'deletedAt' is null then left(t.payload->>'title',120) else '' end,
      'date',t.payload->>'date','time',t.payload->>'time',
      'seriesId',t.payload->>'seriesId','repeat',t.payload->'repeat',
      'completedAt',t.payload->>'completedAt','deletedAt',t.payload->>'deletedAt',
      'reminders',t.payload->'reminders','snoozeUntil',t.payload->>'snoozeUntil'
    )) from public.myday_records t
      where t.user_id = profile.user_id and t.record_id like 'task:%'
        -- Keep ended series markers to avoid reviving an older open instance.
        and ((t.payload->>'completedAt' is null and t.payload->>'deletedAt' is null)
          or t.payload->>'seriesId' is not null)), '[]'::jsonb)
  from public.myday_records profile
  where profile.record_id = 'profile'
    and profile.payload->'notifications'->>'enabled' = 'true'
    and exists (select 1 from public.myday_devices d where d.user_id = profile.user_id)
  order by profile.user_id;
$$;
revoke all on function public.myday_recipients() from public, anon, authenticated;
grant execute on function public.myday_recipients() to service_role;
