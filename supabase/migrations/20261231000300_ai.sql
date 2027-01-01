-- Bound the optional AI endpoint to 10 requests per verified account per UTC day.
create table public.ai_daily_quota (
  id uuid primary key references auth.users(id) on delete cascade,
  period date not null,
  requests integer not null check (requests between 1 and 10)
);
alter table public.ai_daily_quota enable row level security;
revoke all on public.ai_daily_quota from public, anon, authenticated;
grant select, insert, update on public.ai_daily_quota to service_role;

create function public.consume_ai_quota(account uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  today_utc date := (now() at time zone 'utc')::date;
begin
  insert into public.ai_daily_quota as q(id, period, requests)
  values (account, today_utc, 1)
  on conflict (id) do update set
    period = excluded.period,
    requests = case when q.period = excluded.period then q.requests + 1 else 1 end
  where q.period <> excluded.period or q.requests < 10;
  return found;
end
$$;
revoke execute on function public.consume_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid) to service_role;
