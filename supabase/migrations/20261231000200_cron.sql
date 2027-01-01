create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

-- Safe to apply before configuration. The query does nothing until both
-- project-specific secrets have been provisioned in Vault by an operator.
select cron.schedule('myday-send-reminders', '* * * * *', $job$
  select net.http_post(
    url := rtrim(u.decrypted_secret, '/') || '/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type','application/json','x-myday-cron',s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  )
  from vault.decrypted_secrets u, vault.decrypted_secrets s
  where u.name = 'myday_url' and s.name = 'myday_cron_secret';
$job$);

select cron.schedule('myday-expire-deliveries', '11 2 * * *', $job$
  delete from public.myday_deliveries where claimed_at < now() - interval '3 days';
$job$);
