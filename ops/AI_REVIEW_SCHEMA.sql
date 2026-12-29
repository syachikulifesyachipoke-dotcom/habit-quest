-- Independent review snapshot only. All exchanged values are deliberately
-- constrained to fixed action/status codes. No raw conversations, personal
-- health details, employer/client identifiers, or other free text.
create table public.hq_ai_reviews (
  user_id uuid not null references auth.users(id) on delete cascade,
  review_date date not null,
  slot smallint not null check (slot in (9,12,17)),
  generated_at timestamptz not null default now(),
  coverage text not null check (coverage in ('retrieved','unavailable')),
  action_codes text[] not null default '{}',
  action_statuses text[] not null default '{}',
  done_codes text[] not null default '{}',
  confirmed_at timestamptz,
  primary key (user_id, review_date, slot),
  check (cardinality(action_codes) <= 3 and cardinality(action_codes)=cardinality(action_statuses)),
  check (cardinality(action_codes)=0 or array_lower(action_codes,1)=1),
  check (cardinality(action_statuses)=0 or array_lower(action_statuses,1)=1),
  check (cardinality(action_codes)<2 or action_codes[1]<>action_codes[2]),
  check (cardinality(action_codes)<3 or (action_codes[1]<>action_codes[3] and action_codes[2]<>action_codes[3])),
  check (array_position(action_codes,null) is null and array_position(action_statuses,null) is null and array_position(done_codes,null) is null),
  check (action_codes <@ array['exam_research','exam_slides','exam_speed','exam_filler','exam_answer','exam_keywords','exam_mock','work_followup','work_research','private_check','household','personal_research','movie_review','reading','exercise','learning','decision','task_followup','reflection','admin']::text[]),
  check (action_statuses <@ array['todo','in_progress','done','hold','unknown']::text[]),
  check (done_codes <@ action_codes),
  check (coverage <> 'unavailable' or cardinality(action_codes)=0)
);
alter table public.hq_ai_reviews enable row level security;
revoke all on public.hq_ai_reviews from public, anon, authenticated;
grant select on public.hq_ai_reviews to authenticated;
grant update (confirmed_at,done_codes) on public.hq_ai_reviews to authenticated;
create policy hq_ai_review_owner_select on public.hq_ai_reviews for select to authenticated using ((select auth.uid())=user_id);
create policy hq_ai_review_owner_update on public.hq_ai_reviews for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
-- Invoker rights + RLS; update one code atomically to avoid cross-device lost updates.
create function public.hq_ai_review_set_done(p_date date,p_slot smallint,p_code text,p_done boolean)
returns boolean language sql security invoker set search_path = '' as $$
  with changed as (
    update public.hq_ai_reviews
       set done_codes=case when p_done then
            case when p_code=any(done_codes) then done_codes else array_append(done_codes,p_code) end
          else array_remove(done_codes,p_code) end
     where user_id=(select auth.uid()) and review_date=p_date and slot=p_slot
       and p_code=any(action_codes) and p_done is not null
     returning 1
  ) select exists(select 1 from changed);
$$;
revoke all on function public.hq_ai_review_set_done(date,smallint,text,boolean) from public, anon;
grant execute on function public.hq_ai_review_set_done(date,smallint,text,boolean) to authenticated;
