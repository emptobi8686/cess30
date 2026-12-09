-- 059_admin_self_publish
-- Why: the department administrator asked to publish their own uploads directly. Until now only
-- appointed tutors with "Allow direct publishing" could publish their own tutorials; an
-- administrator's upload had to be approved by someone else first.
-- What changes:
--   * self_publish_tutorial: an administrator may publish their own tutorial at once, to any
--     audience. Still author-only, still refused for AI-written tutorials, still needs an audience,
--     and still recorded in tutorial_review_events ("Published without review by an administrator.").
--   * tutorials_publication_gate: accepts that self-publish from an administrator.
-- Not changed: reviews of other people's work, tutors' rules, AI-written tutorials, row-level
-- security. No data is changed by this migration.
-- Rollback: supabase/rollback/059_admin_self_publish_down.sql (restores the 047 versions).

create or replace function public.tutorials_publication_gate()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  -- Set only by self_publish_tutorial; checked again here so it can never be borrowed.
  v_self boolean := coalesce(current_setting('blueprint.self_publish', true), '') = new.id::text
    and (public.is_admin() or public.tutor_may_publish(auth.uid(), new.level_code, new.course_id, new.offering_id));
  v_content_changed boolean;
  v_trusted boolean;
begin
  if tg_op = 'UPDATE' then
    v_content_changed := new.title is distinct from old.title or new.description is distinct from old.description
      or new.topic is distinct from old.topic or new.learning_objectives is distinct from old.learning_objectives
      or new.external_url is distinct from old.external_url or new.provider_video_id is distinct from old.provider_video_id
      or new.level_code is distinct from old.level_code or new.course_id is distinct from old.course_id
      or new.offering_id is distinct from old.offering_id;

    -- Re-review on change: editing a published AI tutorial unpublishes it.
    if old.status = 'published' and new.is_ai_generated and v_content_changed then
      new.status := 'in_review';
      new.review_status := 'pending';
      new.academic_reviewer_id := null;
      new.reviewed_at := null;
      new.self_published := false;
      insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
      values (new.id, 'reset_on_edit', v_uid, 'Edited after publication; needs a new review.');
      return new;
    end if;

    -- An approved or published tutorial edited by someone not trusted for its scope goes back
    -- to review, so unreviewed content never reaches students.
    if v_content_changed and v_uid is not null and (old.status = 'published' or old.review_status = 'approved') then
      v_trusted := public.user_has_capability(v_uid, 'department_admin')
        or ((new.level_code is not null or new.course_id is not null or new.offering_id is not null)
            and (public.user_has_capability(v_uid, 'level_coordinator', new.level_code, new.course_id, new.offering_id)
                 or public.tutor_may_publish(v_uid, new.level_code, new.course_id, new.offering_id)));
      if not v_trusted then
        new.status := case when old.status = 'published' then 'in_review' else new.status end;
        new.review_status := 'pending';
        new.academic_reviewer_id := null;
        new.reviewed_at := null;
        new.self_published := false;
        insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
        values (new.id, 'reset_on_edit', v_uid, 'Edited after approval; needs a new review.');
        return new;
      end if;
    end if;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if new.is_ai_generated and v_self then
      raise exception 'AI-generated tutorials always need an independent review.';
    end if;
    if new.review_status <> 'approved' and not v_self then
      raise exception 'This tutorial must be reviewed and approved before publishing.';
    end if;
    if not exists (select 1 from public.tutorial_audiences where tutorial_id = new.id) then
      raise exception 'Choose who should see this tutorial before publishing it.';
    end if;
    if new.is_ai_generated and not public.tutorial_reviewer_allowed(new.academic_reviewer_id, new) then
      raise exception 'AI-generated tutorials need an approval from a different, authorised reviewer.';
    end if;
    new.self_published := v_self;
    new.published_by := coalesce(new.published_by, v_uid);
    new.published_at := coalesce(new.published_at, now());
  end if;
  if new.status = 'removed' and (tg_op = 'INSERT' or old.status is distinct from 'removed') then
    new.removed_at := coalesce(new.removed_at, now());
  end if;
  return new;
end;
$$;


create or replace function public.self_publish_tutorial(p_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tutorials%rowtype;
  v_admin boolean := public.is_admin();
begin
  if v_uid is null then raise exception 'Authenticated session required.'; end if;
  select * into v_t from public.tutorials where id = p_id for update;
  if not found then raise exception 'Tutorial not found.'; end if;
  if v_t.created_by <> v_uid then raise exception 'Only the author can publish without review.'; end if;
  if v_t.is_ai_generated or v_t.source_type = 'ai_generated' then
    raise exception 'AI-generated tutorials always need an independent review.';
  end if;
  if v_t.status not in ('draft', 'in_review') then raise exception 'Only drafts and tutorials in review can be published.'; end if;
  if not v_admin and not public.tutor_may_publish(v_uid, v_t.level_code, v_t.course_id, v_t.offering_id) then
    raise exception 'You are not trusted to publish without review for this level.';
  end if;
  if not exists (select 1 from public.tutorial_audiences where tutorial_id = p_id) then
    raise exception 'Choose who should see this tutorial before publishing it.';
  end if;
  if not v_admin and exists (
    select 1 from public.tutorial_audiences a
    where a.tutorial_id = p_id
      and not (a.audience_kind in ('level', 'course', 'offering')
               and public.has_capability('tutor', a.level_code, a.course_id, a.offering_id))
  ) then
    raise exception 'You can only publish to your own level.';
  end if;

  perform set_config('blueprint.self_publish', p_id::text, true);
  update public.tutorials set status = 'published' where id = p_id;
  perform set_config('blueprint.self_publish', '', true);
  insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
  values (p_id, 'self_published', v_uid,
          case when v_admin then 'Published without review by an administrator.' else 'Published without review by a trusted tutor.' end);
end;
$$;

