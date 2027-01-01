// Run in an isolated in-memory PostgreSQL without touching Supabase or user data.
// deno run --no-config --node-modules-dir=none --no-lock --allow-read --allow-env supabase/tests/rls.ts
import { PGlite } from 'npm:@electric-sql/pglite@0.3.14'
import assert from 'node:assert/strict'

const db = new PGlite()
const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'
try {
  // Stub only the platform-owned tables, roles and JWT reader.
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${alice}'), ('${bob}');
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub')::uuid $$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects(bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as
      $$ select string_to_array($1, '/') $$;
    grant usage on schema auth,storage to authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
  `)
  const migration = new URL('../migrations/20261231000100_myday.sql', import.meta.url)
  await db.exec(await Deno.readTextFile(migration))
  const login = (id: string) => db.exec(`set role authenticated; set request.jwt.claim.sub = '${id}';`)
  await login(alice)
  const task = {
    id: '1',
    title: 'Private task',
    notes: 'Private note',
    updatedAt: '2027-01-02T00:00:00Z',
    date: '2027-01-08',
    time: '17:00',
    reminders: [10],
  }
  const profile = { notifications: { enabled: true }, updatedAt: task.updatedAt }
  const merge = (owner: string, payload: typeof task) =>
    db.query('select public.myday_merge($1, $2::jsonb)', [
      owner,
      JSON.stringify([
        { record_id: 'task:1', payload },
        { record_id: 'profile', payload: profile },
      ]),
    ])
  await merge(alice, task)
  await merge(alice, { ...task, title: 'Stale version', updatedAt: '2027-01-01T00:00:00Z' })
  const row = await db.query<{ title: string }>(
    "select payload->>'title' as title from myday_records where record_id='task:1'",
  )
  assert.equal(row.rows[0].title, task.title)
  await db.exec(`
    insert into storage.objects values ('myday-attachments', '${alice}/file');
    insert into public.myday_devices (user_id,endpoint,keys)
      values ('${alice}','https://example.com/mock','{"auth":"a","p256dh":"b"}');
  `)
  await login(bob)
  for (const table of ['myday_records', 'storage.objects', 'myday_devices']) {
    assert.equal((await db.query('select * from ' + table)).rows.length, 0)
  }
  await assert.rejects(merge(alice, task))
  await assert.rejects(
    db.exec(`insert into storage.objects values ('myday-attachments', '${alice}/injected')`),
  )
  await assert.rejects(db.exec('select * from public.myday_recipients()'))
  await db.exec('set role service_role')
  const batch = await db.query<{ tasks: { title: string; notes?: string }[] }>(
    'select * from public.myday_recipients()',
  )
  assert.equal(batch.rows.length, 1)
  assert.equal(batch.rows[0].tasks[0].title, task.title)
  assert.equal(batch.rows[0].tasks[0].notes, undefined)
  console.log('Passed version, isolation, attachment and delivery audience checks.')
} finally {
  await db.close()
}
