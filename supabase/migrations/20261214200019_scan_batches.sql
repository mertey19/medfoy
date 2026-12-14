-- One reservation per PDF. Each independent HTTP request runs a bounded OCR
-- batch. Only encrypted results and counters survive the lifetime of a worker.
alter table medfoy.scans
  add column part_sizes integer[],
  add column claimed integer[] not null default '{}';

create or replace function public.medfoy_scan_part(
  op text, ticket text, bytes_in integer, part integer, packed text default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  job medfoy.scans%rowtype;
  sizes integer[];
  budget jsonb;
  results jsonb;
  complete boolean;
begin
  if ticket is null or ticket !~ '^[a-f0-9]{64}$' then return '{"code":403}'; end if;
  perform pg_catalog.pg_advisory_xact_lock(193405, 21);
  if op='reserve' then
    if packed is null or packed !~ '^[1-9][0-9]{0,7}(,[1-9][0-9]{0,7}){1,4}$'
       or bytes_in is null or bytes_in not between 1 and 32000000 then
      return '{"code":413}';
    end if;
    sizes := string_to_array(packed, ',')::integer[];
    if (select sum(s) from unnest(sizes) s) <> bytes_in then return '{"code":413}'; end if;
    -- 300 jobs already allow 7,200 page calls. Limit the additional fan-out
    -- to 4,800 per rolling month, including all retries and cancellations.
    if (select coalesce(sum((cardinality(part_sizes)-1)*24),0) from medfoy.scans
          where part_sizes is not null and created>now()-interval '31 days')
          + (cardinality(sizes)-1)*24 > 4800 then return '{"code":429}'; end if;
    budget := public.medfoy_scan('reserve',ticket,bytes_in,null);
    if budget->>'code'<>'201' then return budget; end if;
    -- Prepay the part requests while holding the same lock as the normal
    -- quota ledger. A successful reservation leaves at least 600 calls.
    update medfoy.requests set calls=calls+cardinality(sizes)
      where day=(now() at time zone 'UTC')::date;
    update medfoy.scans set part_sizes=sizes, phase='running' where id=ticket;
    return budget;
  end if;

  select * into job from medfoy.scans where id=ticket for update;
  if not found or job.phase<>'running' or job.expires<=now() or job.part_sizes is null then
    return '{"code":410}';
  end if;
  if part is null or part not between 1 and cardinality(job.part_sizes) then
    return '{"code":409}';
  end if;
  if op='claim' and not (part=any(job.claimed)) and job.part_sizes[part]=bytes_in then
    update medfoy.scans set claimed=array_append(claimed,part),
      expires=case when cardinality(claimed)+1=cardinality(part_sizes)
        then now()+interval '140 seconds' else expires end
      where id=ticket;
    return '{"code":202}';
  elsif op='finish' and part=any(job.claimed) and packed is not null then
    results := coalesce(job.result::jsonb,'{}'::jsonb);
    if results ? part::text then return '{"code":409}'; end if;
    results := results || jsonb_build_object(part::text,packed);
    if octet_length(results::text)>1400000 then return '{"code":413}'; end if;
    complete := (select count(*) from jsonb_object_keys(results))=cardinality(job.part_sizes);
    update medfoy.scans set result=results::text,
      phase=case when complete then 'ready' else 'running' end,
      expires=case when complete then now()+interval '6 hours' else expires end
      where id=ticket;
    return '{"code":204}';
  end if;
  return '{"code":409}';
end;
$$;
revoke all on function public.medfoy_scan_part(text,text,integer,integer,text) from public, anon, authenticated;
grant execute on function public.medfoy_scan_part(text,text,integer,integer,text) to service_role;
