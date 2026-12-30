-- Standalone private inbox: no changes to Habit Quest records or user Auth.
create table public.ai_secretary_tasks (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 160 and title=btrim(title)),
 category text not null default 'other' check(category in ('work','learning','personal','research','errand','idea','other')),
 priority text not null default 'normal' check(priority in ('high','normal','low')),
 due_date date,
 status text not null default 'open' check(status in ('open','done','archived')),
 source text not null default 'manual' check(source in ('manual','chat','recovered')),
 capture_key text not null default gen_random_uuid()::text check(char_length(capture_key) between 1 and 64),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 completed_at timestamptz,
 unique(user_id,capture_key)
);
create unique index ai_secretary_open_task_unique on public.ai_secretary_tasks
 (user_id, lower(regexp_replace(title,'[[:space:]]+',' ','g')), coalesce(due_date,'infinity'::date)) where status='open';
create index ai_secretary_owner_status_due on public.ai_secretary_tasks(user_id,status,due_date,created_at desc);
alter table public.ai_secretary_tasks enable row level security;
revoke all on public.ai_secretary_tasks from public,anon,authenticated;
grant select on public.ai_secretary_tasks to authenticated;
grant insert(title,category,priority,due_date) on public.ai_secretary_tasks to authenticated;
grant update(title,category,priority,due_date,status) on public.ai_secretary_tasks to authenticated;
create policy ai_secretary_tasks_select on public.ai_secretary_tasks for select to authenticated using ((select auth.uid())=user_id);
create policy ai_secretary_tasks_insert on public.ai_secretary_tasks for insert to authenticated with check ((select auth.uid())=user_id);
create policy ai_secretary_tasks_update on public.ai_secretary_tasks for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create schema ai_secretary_private;
revoke all on schema ai_secretary_private from public,anon,authenticated;
create table ai_secretary_private.recipient (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table ai_secretary_private.recipient enable row level security;
create policy ai_secretary_recipient_no_client_access on ai_secretary_private.recipient for all to public using (false) with check (false);
insert into ai_secretary_private.recipient(user_id)
 select h.user_id from public.habit_states h join auth.users u on h.user_id=u.id
 where (select count(*) from public.habit_states)=1 and (select count(*) from auth.users)=1;
do $$ begin if (select count(*) from ai_secretary_private.recipient)<>1 then raise exception 'Cannot identify sole existing owner; migration aborted'; end if; end $$;
create function ai_secretary_private.stamp_task() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.updated_at=now();
 if new.status='done' and old.status<>'done' then new.completed_at=now();
 elsif new.status='open' then new.completed_at=null;
 end if;
 return new;
end;
$$;
revoke all on function ai_secretary_private.stamp_task() from public,anon,authenticated;
create trigger ai_secretary_task_stamp before update on public.ai_secretary_tasks for each row execute function ai_secretary_private.stamp_task();
-- Only a privileged connected owner-side automation/SQL client may call capture.
-- No exposed API, bearer token, service-role key or user identifier in frontend.
create function ai_secretary_private.capture_task(
 p_title text, p_due date default null, p_category text default 'other',
 p_priority text default 'normal', p_capture_day date default (timezone('Asia/Tokyo',now())::date),
 p_source text default 'chat'
) returns table(result text,task_id uuid) language plpgsql security invoker set search_path='' as $$
declare owner_id uuid; normalized text; fingerprint text; found_id uuid; inserted_id uuid;
begin
 select r.user_id into owner_id from ai_secretary_private.recipient r where r.singleton;
 if owner_id is null then return query select 'owner_missing'::text,null::uuid;return;end if;
 normalized=regexp_replace(btrim(p_title),'[[:space:]]+',' ','g');
 if normalized is null or char_length(normalized) not between 1 and 160
  or p_category is null or p_category not in ('work','learning','personal','research','errand','idea','other')
  or p_priority is null or p_priority not in ('high','normal','low') or p_capture_day is null
  or p_source is null or p_source not in ('chat','recovered')
 then return query select 'invalid'::text,null::uuid;return;end if;
 fingerprint=md5(lower(normalized)||'|'||coalesce(p_due::text,'-')||'|'||p_capture_day::text);
 insert into public.ai_secretary_tasks(user_id,title,due_date,category,priority,source,capture_key)
 values(owner_id,normalized,p_due,p_category,p_priority,p_source,fingerprint)
 on conflict do nothing returning id into inserted_id;
 if inserted_id is not null then return query select 'created'::text,inserted_id;return;end if;
 select t.id into found_id from public.ai_secretary_tasks t where t.user_id=owner_id and
 (t.capture_key=fingerprint or (t.status='open' and lower(regexp_replace(t.title,'[[:space:]]+',' ','g'))=lower(normalized) and t.due_date is not distinct from p_due))
 order by t.created_at desc limit 1;
 return query select case when found_id is null then 'conflict' else 'exists' end::text,found_id;
end;
$$;
revoke all on function ai_secretary_private.capture_task(text,date,text,text,date,text) from public,anon,authenticated;

create table public.ai_secretary_sync (
 user_id uuid not null references auth.users(id) on delete cascade,
 run_date date not null,
 slot smallint not null check(slot in (9,12,17)),
 outcome text not null check(outcome in ('retrieved','unavailable')),
 created_count integer not null default 0 check(created_count>=0),
 generated_at timestamptz not null default now(),
 primary key(user_id,run_date,slot)
);
alter table public.ai_secretary_sync enable row level security;
revoke all on public.ai_secretary_sync from public,anon,authenticated;
grant select on public.ai_secretary_sync to authenticated;
create policy ai_secretary_sync_select on public.ai_secretary_sync for select to authenticated using ((select auth.uid())=user_id);
create function ai_secretary_private.record_sync(p_day date,p_slot smallint,p_outcome text,p_count integer)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare owner_id uuid;
begin
 select user_id into owner_id from ai_secretary_private.recipient where singleton;
 if owner_id is null then return false; end if;
 insert into public.ai_secretary_sync(user_id,run_date,slot,outcome,created_count)
 values(owner_id,p_day,p_slot,p_outcome,p_count) on conflict do nothing;
 return exists(select 1 from public.ai_secretary_sync where user_id=owner_id and run_date=p_day and slot=p_slot);
end;
$$;
revoke all on function ai_secretary_private.record_sync(date,smallint,text,integer) from public,anon,authenticated;
