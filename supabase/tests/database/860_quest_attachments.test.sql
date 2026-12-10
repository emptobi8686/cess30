-- 062: a quest can carry one attached picture or PDF in the private quest-files bucket.
begin;
\ir _helpers.psql
select plan(9);

select tests.create_user('qa-admin@test.local', '{"full_name":"Admin","matric_number":"986000001"}') as adm \gset
select tests.create_user('qa-s1@test.local', '{"full_name":"Ada Student","matric_number":"986000002"}') as s1 \gset
select tests.make_admin(:'adm');

\set q1 '00000000-0000-0000-0000-0000000086a1'
\set good '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png'
select tests.as_postgres();
set local role service_role;
insert into public.quests (id, title, description, xp_reward, created_by)
values (:'q1', 'Read the beam diagram', 'Find the reactions in the attached diagram', 40, :'adm');
reset role;

select is((select attachment_path from public.quests where id = :'q1'), null, 'existing quests have no attachment');

select tests.authenticate_as(:'adm');
select lives_ok(
  format($$update public.quests set attachment_path = %L, attachment_name = 'beam.png' where id = %L$$, :'good', :'q1'),
  'a quest manager attaches a file');
select is((select attachment_name from public.quests where id = :'q1'), 'beam.png', 'the file name is stored');
select throws_ok(
  format($$update public.quests set attachment_path = '../secret.png', attachment_name = 'x' where id = %L$$, :'q1'),
  '23514', null, 'a path outside the expected shape is refused');
select throws_ok(
  format($$update public.quests set attachment_path = %L, attachment_name = null where id = %L$$, :'good', :'q1'),
  '23514', null, 'an attachment needs a name');
select throws_ok(
  format($$update public.quests set attachment_path = null, attachment_name = 'orphan.pdf' where id = %L$$, :'q1'),
  '23514', null, 'a name without a file is refused');
select lives_ok(
  format($$update public.quests set attachment_path = null, attachment_name = null where id = %L$$, :'q1'),
  'the attachment can be removed');

select tests.as_postgres();
select is((select public from storage.buckets where id = 'quest-files'), false, 'the quest-files bucket is private');
select is(
  (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and (qual like '%quest-files%' or with_check like '%quest-files%')),
  0, 'signed-in users get no direct access to quest-files');

select * from finish();
rollback;
