-- Only the scan function holds the service credential. Browsers have no table or RPC grants.
create schema if not exists medfoy;
revoke all on schema medfoy from public, anon, authenticated;
grant usage on schema medfoy to service_role;
create table medfoy.scans (
  id text primary key check (id ~ '^[a-f0-9]{64}$'),
  created timestamptz not null default now(),
  expires timestamptz not null default now()+interval '5 minutes',
  bytes integer not null check (bytes between 1 and 32000000),
  phase text not null default 'upload' check (phase in ('upload','running','ready','closed')),
  reads smallint not null default 0,
  result text check (octet_length(result)<=1400000)
);
create table medfoy.requests (
  day date primary key,
  calls integer not null default 0
);
alter table medfoy.scans enable row level security;
alter table medfoy.requests enable row level security;
revoke all on medfoy.scans, medfoy.requests from public, anon, authenticated;
grant select,insert,update,delete on medfoy.scans, medfoy.requests to service_role;

create or replace function public.medfoy_scan(op text, ticket text, bytes_in integer default 0, packed text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  job medfoy.scans%rowtype;
  today date := (now() at time zone 'UTC')::date;
  n integer;
begin
  if ticket is null or ticket !~ '^[a-f0-9]{64}$' then return '{"code":403}'; end if;
  -- One transaction for all clients, including reservations made by other Edge isolates.
  perform pg_catalog.pg_advisory_xact_lock(193405, 21);
  if op='cancel' then
    update medfoy.scans set phase='closed', result=null where id=ticket;
    return '{"code":204}';
  end if;
  if op in ('reserve','start','status') then
    insert into medfoy.requests(day,calls) values(today,1)
    on conflict(day) do update set calls=medfoy.requests.calls+1
    where medfoy.requests.calls<2000 returning calls into n;
    if n is null or (op='reserve' and n>1400) then return '{"code":429}'; end if;
  end if;
  if op='reserve' then
    if bytes_in is null or bytes_in not between 1 and 32000000 then return '{"code":413}'; end if;
    if pg_database_size(current_database()) >= 250000000 or exists (
      select 1 from medfoy.scans where created>now()-interval '31 days'
      having count(*)>=300 or sum(bytes)+bytes_in>1200000000
        or count(*) filter(where created>now()-interval '24 hours')>=20
        or count(*) filter(where phase in ('upload','running') and expires>now())>=3
    ) then return '{"code":429}'; end if;
    insert into medfoy.scans(id,bytes) values(ticket,bytes_in);
    return '{"code":201}';
  end if;
  select * into job from medfoy.scans where id=ticket;
  if not found or job.phase='closed' or job.expires<=now() then return '{"code":410}'; end if;
  if op='start' and job.phase='upload' and job.bytes=bytes_in then
    update medfoy.scans set phase='running', expires=now()+interval '140 seconds' where id=ticket;
    return '{"code":202}';
  elsif op='finish' and job.phase='running' and packed is not null then
    update medfoy.scans set phase='ready',result=packed,expires=now()+interval '6 hours' where id=ticket;
    return '{"code":204}';
  elsif op='status' and job.phase='running' then
    return '{"code":202}';
  elsif op='status' and job.phase='ready' and job.reads<2 then
    update medfoy.scans set reads=reads+1 where id=ticket;
    return jsonb_build_object('code',200,'data',job.result);
  end if;
  return '{"code":409}';
end;
$$;
revoke all on function public.medfoy_scan(text,text,integer,text) from public, anon, authenticated;
grant execute on function public.medfoy_scan(text,text,integer,text) to service_role;

create extension if not exists pg_cron;
select cron.schedule('medfoy-purge','*/5 * * * *',$job$
  update medfoy.scans set result=null,phase='closed' where phase<>'closed' and expires<=now();
  delete from medfoy.scans where created<now()-interval '32 days';
  delete from medfoy.requests where day<current_date-32;
$job$);
