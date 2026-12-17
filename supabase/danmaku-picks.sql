-- ============================================================
-- 弹幕点歌（新增功能）：在 song_picks 上做加法 + 新 RPC + 识别记录表
-- 只新增/扩展点歌台自己的对象；不改 songs / requests / settings / request_rate_limits。
-- 需要先执行过 pick-console.sql（song_picks / song_pick_settings 已存在）。
-- 在 Supabase 网页 → SQL Editor 里整段执行一次即可（可重复执行）。
-- ============================================================

create extension if not exists pgcrypto;

-- 点歌来源：web=点歌台网页/手动，danmaku=B站弹幕
alter table public.song_picks add column if not exists source text not null default 'web';
do $$
begin
  alter table public.song_picks
    add constraint song_picks_source_check check (source in ('web', 'danmaku'));
exception
  when duplicate_object then null;
end $$;

-- 点歌人昵称快照：弹幕点歌=B站昵称；网页点歌为空（前端显示“点歌台”）
alter table public.song_picks add column if not exists requester_name text not null default '';

-- 弹幕消息 ID（去重用；网页点歌为 NULL）
alter table public.song_picks add column if not exists danmaku_msg_id text;

create unique index if not exists song_picks_danmaku_msg_uidx
  on public.song_picks (danmaku_msg_id)
  where danmaku_msg_id is not null;

-- 歌名归一化：去首尾空格、全角空格转半角、连续空格合并、英文小写
-- 与前端 pickTitleKey 保持一致；用于“同歌排队防重 / 已唱 10 分钟”按歌名文字比较。
create or replace function public.pick_title_key(p_title text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(btrim(regexp_replace(replace(coalesce(p_title, ''), '　', ' '), '\s+', ' ', 'g')))
$$;

-- 同一首歌名（归一化后）同时只能有一条 queued/playing
create unique index if not exists song_picks_active_title_uidx
  on public.song_picks (public.pick_title_key(song_title))
  where status in ('queued', 'playing');

-- 弹幕识别记录（控制台最近 50 条；同时做消息 ID 去重）
create table if not exists public.danmaku_pick_events (
  id uuid primary key default gen_random_uuid(),
  msg_id text not null unique,
  uid_hash text not null,
  uname text not null default '',
  raw_text text not null,
  song_title text not null default '',
  result_code text not null,
  result_message text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists danmaku_pick_events_created_idx
  on public.danmaku_pick_events (created_at desc);

alter table public.danmaku_pick_events enable row level security;
revoke all on table public.danmaku_pick_events from anon, authenticated;
grant select, insert, update, delete on table public.danmaku_pick_events to service_role;

-- ============================================================
-- 网页点歌 RPC（替换原版）：校验仍按 song_id；同歌/已唱增加按歌名文字比较
-- 这样弹幕先点/唱了《七里香》，网页点歌也会被同一个“同歌/已唱”规则拦住，反之亦然。
-- ============================================================
create or replace function public.create_song_pick(
  p_song_id uuid,
  p_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.song_pick_settings%rowtype;
  v_song public.songs%rowtype;
  v_pick public.song_picks%rowtype;
  v_title_key text;
  v_last_pick timestamptz;
  v_played_until timestamptz;
  v_active_count integer;
  v_queued_count integer;
  v_remaining integer;
begin
  if p_song_id is null or p_ip_hash is null or char_length(p_ip_hash) < 16 then
    return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', '请求无效');
  end if;

  perform pg_advisory_xact_lock(hashtext('song_pick')::bigint);

  select * into v_settings from public.song_pick_settings where id = 1;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_configured', 'message', '点歌台尚未配置');
  end if;

  if not v_settings.is_open then
    return jsonb_build_object('ok', false, 'code', 'closed', 'message', '未开播，暂不接受点歌');
  end if;

  select * into v_song from public.songs where id = p_song_id and is_public = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'song_not_found', 'message', '歌曲不存在或未公开');
  end if;

  v_title_key := public.pick_title_key(v_song.title);

  if exists (
    select 1 from public.song_picks
    where status in ('queued', 'playing')
      and (song_id = p_song_id or public.pick_title_key(song_title) = v_title_key)
  ) then
    return jsonb_build_object('ok', false, 'code', 'song_in_queue', 'message', '这首歌已经在排队了');
  end if;

  if v_settings.played_block_minutes > 0 then
    select max(finished_at) into v_played_until
    from public.song_picks
    where status = 'played'
      and (song_id = p_song_id or public.pick_title_key(song_title) = v_title_key)
      and finished_at > now() - make_interval(mins => v_settings.played_block_minutes);

    if v_played_until is not null then
      v_remaining := greatest(
        1,
        ceil(extract(epoch from (v_played_until + make_interval(mins => v_settings.played_block_minutes) - now())))::integer
      );
      return jsonb_build_object(
        'ok', false,
        'code', 'song_played_recently',
        'retry_after_seconds', v_remaining,
        'message', '刚唱过，' || greatest(1, ceil(v_remaining / 60.0))::integer || ' 分钟后再点'
      );
    end if;
  end if;

  if v_settings.cooldown_seconds > 0 then
    select max(created_at) into v_last_pick
    from public.song_picks
    where ip_hash = p_ip_hash;

    if v_last_pick is not null and v_last_pick > now() - make_interval(secs => v_settings.cooldown_seconds) then
      v_remaining := greatest(
        1,
        ceil(extract(epoch from (v_last_pick + make_interval(secs => v_settings.cooldown_seconds) - now())))::integer
      );
      return jsonb_build_object(
        'ok', false,
        'code', 'cooldown',
        'retry_after_seconds', v_remaining,
        'message', '还需等待 ' || lpad((v_remaining / 60)::text, 2, '0') || ':' || lpad((v_remaining % 60)::text, 2, '0')
      );
    end if;
  end if;

  select count(*) into v_active_count
  from public.song_picks
  where status in ('queued', 'playing');

  if v_active_count >= v_settings.queue_limit then
    return jsonb_build_object(
      'ok', false,
      'code', 'queue_full',
      'message', '队列已满（' || v_settings.queue_limit || ' 首）'
    );
  end if;

  select count(*) into v_queued_count
  from public.song_picks
  where status = 'queued';

  insert into public.song_picks (song_id, song_title, song_artist, status, ip_hash, source, requester_name)
  values (p_song_id, v_song.title, v_song.artist, 'queued', p_ip_hash, 'web', '')
  returning * into v_pick;

  return jsonb_build_object(
    'ok', true,
    'pick_id', v_pick.id,
    'position', v_queued_count + 1,
    'queue_count', v_active_count + 1,
    'cooldown_seconds', v_settings.cooldown_seconds,
    'message', '已加入点歌队列'
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'song_in_queue', 'message', '这首歌已经在排队了');
end;
$$;

revoke all on function public.create_song_pick(uuid, text) from public, anon, authenticated;
grant execute on function public.create_song_pick(uuid, text) to service_role;

-- ============================================================
-- 弹幕点歌 RPC：不查歌单，直接把弹幕歌名入队
-- 规则：开播开关 / B站用户120s / 同歌名防重 / 已唱10分钟 / 队列20 / 消息ID去重
-- ============================================================
create or replace function public.create_danmaku_song_pick(
  p_song_title text,
  p_requester_name text,
  p_identity_hash text,
  p_msg_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.song_pick_settings%rowtype;
  v_pick public.song_picks%rowtype;
  v_existing uuid;
  v_title text;
  v_title_key text;
  v_requester text;
  v_last_pick timestamptz;
  v_played_until timestamptz;
  v_active_count integer;
  v_queued_count integer;
  v_remaining integer;
begin
  if p_song_title is null or p_requester_name is null or p_identity_hash is null or p_msg_id is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', '请求无效');
  end if;

  if btrim(p_msg_id) = '' or char_length(p_identity_hash) < 16 then
    return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', '请求无效');
  end if;

  v_title := btrim(regexp_replace(replace(p_song_title, '　', ' '), '\s+', ' ', 'g'));

  if v_title = '' then
    return jsonb_build_object('ok', false, 'code', 'empty_title', 'message', '歌名为空');
  end if;

  if char_length(v_title) > 30 then
    return jsonb_build_object('ok', false, 'code', 'title_too_long', 'message', '歌名超过 30 个字符');
  end if;

  v_requester := left(btrim(coalesce(p_requester_name, '')), 64);
  if v_requester = '' then
    v_requester := 'B站用户';
  end if;

  perform pg_advisory_xact_lock(hashtext('song_pick')::bigint);

  -- 消息 ID 去重：断线重连/重复投递不会重复入队
  select id into v_existing from public.song_picks where danmaku_msg_id = p_msg_id limit 1;
  if v_existing is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate_msg', 'message', '这条弹幕已经处理过了');
  end if;

  select * into v_settings from public.song_pick_settings where id = 1;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_configured', 'message', '点歌台尚未配置');
  end if;

  if not v_settings.is_open then
    return jsonb_build_object('ok', false, 'code', 'closed', 'message', '未开播，暂不接受点歌');
  end if;

  v_title_key := public.pick_title_key(v_title);

  if exists (
    select 1 from public.song_picks
    where status in ('queued', 'playing')
      and public.pick_title_key(song_title) = v_title_key
  ) then
    return jsonb_build_object('ok', false, 'code', 'song_in_queue', 'message', '这首歌已经在排队了');
  end if;

  if v_settings.played_block_minutes > 0 then
    select max(finished_at) into v_played_until
    from public.song_picks
    where status = 'played'
      and public.pick_title_key(song_title) = v_title_key
      and finished_at > now() - make_interval(mins => v_settings.played_block_minutes);

    if v_played_until is not null then
      v_remaining := greatest(
        1,
        ceil(extract(epoch from (v_played_until + make_interval(mins => v_settings.played_block_minutes) - now())))::integer
      );
      return jsonb_build_object(
        'ok', false,
        'code', 'song_played_recently',
        'retry_after_seconds', v_remaining,
        'message', '刚唱过，' || greatest(1, ceil(v_remaining / 60.0))::integer || ' 分钟后再点'
      );
    end if;
  end if;

  if v_settings.cooldown_seconds > 0 then
    select max(created_at) into v_last_pick
    from public.song_picks
    where ip_hash = p_identity_hash;

    if v_last_pick is not null and v_last_pick > now() - make_interval(secs => v_settings.cooldown_seconds) then
      v_remaining := greatest(
        1,
        ceil(extract(epoch from (v_last_pick + make_interval(secs => v_settings.cooldown_seconds) - now())))::integer
      );
      return jsonb_build_object(
        'ok', false,
        'code', 'cooldown',
        'retry_after_seconds', v_remaining,
        'message', '还需等待 ' || lpad((v_remaining / 60)::text, 2, '0') || ':' || lpad((v_remaining % 60)::text, 2, '0')
      );
    end if;
  end if;

  select count(*) into v_active_count
  from public.song_picks
  where status in ('queued', 'playing');

  if v_active_count >= v_settings.queue_limit then
    return jsonb_build_object(
      'ok', false,
      'code', 'queue_full',
      'message', '队列已满（' || v_settings.queue_limit || ' 首）'
    );
  end if;

  select count(*) into v_queued_count
  from public.song_picks
  where status = 'queued';

  insert into public.song_picks (
    song_id, song_title, song_artist, status, ip_hash, source, requester_name, danmaku_msg_id
  )
  values (null, v_title, '', 'queued', p_identity_hash, 'danmaku', v_requester, p_msg_id)
  returning * into v_pick;

  return jsonb_build_object(
    'ok', true,
    'pick_id', v_pick.id,
    'position', v_queued_count + 1,
    'queue_count', v_active_count + 1,
    'cooldown_seconds', v_settings.cooldown_seconds,
    'title', v_title,
    'message', '已加入点歌队列'
  );
exception
  when unique_violation then
    if exists (select 1 from public.song_picks where danmaku_msg_id = p_msg_id) then
      return jsonb_build_object('ok', false, 'code', 'duplicate_msg', 'message', '这条弹幕已经处理过了');
    end if;
    return jsonb_build_object('ok', false, 'code', 'song_in_queue', 'message', '这首歌已经在排队了');
end;
$$;

revoke all on function public.create_danmaku_song_pick(text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_danmaku_song_pick(text, text, text, text) to service_role;

-- ============================================================
-- 执行后自检（可选）：
-- select column_name, data_type from information_schema.columns where table_name='song_picks' and column_name in ('source','requester_name','danmaku_msg_id');
-- select proname from pg_proc where proname in ('pick_title_key','create_danmaku_song_pick');
-- ============================================================
