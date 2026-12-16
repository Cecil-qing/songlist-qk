-- ============================================================
-- 小花杧的点歌台：新增表 / 索引 / RPC
-- 只新增对象，不修改现有 songs / requests / settings 等表。
-- 在 Supabase 网页 → SQL Editor 里整段执行一次即可（可重复执行）。
-- ============================================================

create extension if not exists pgcrypto;

-- 点歌状态枚举
do $$
begin
  create type public.song_pick_status as enum ('queued', 'playing', 'played', 'skipped');
exception
  when duplicate_object then null;
end $$;

-- 点歌台设置（单例，默认关闭；开播时在控制台手动打开）
create table if not exists public.song_pick_settings (
  id smallint primary key default 1 check (id = 1),
  is_open boolean not null default false,
  cooldown_seconds integer not null default 120 check (cooldown_seconds between 0 and 3600),
  queue_limit integer not null default 20 check (queue_limit between 1 and 100),
  played_block_minutes integer not null default 10 check (played_block_minutes between 0 and 1440),
  updated_at timestamptz not null default now()
);

insert into public.song_pick_settings (id) values (1) on conflict (id) do nothing;

alter table public.song_pick_settings enable row level security;
revoke all on table public.song_pick_settings from anon, authenticated;
grant select, insert, update on table public.song_pick_settings to service_role;

-- 点歌队列 / 历史
create table if not exists public.song_picks (
  id uuid primary key default gen_random_uuid(),
  song_id uuid references public.songs (id) on delete set null,
  song_title text not null,
  song_artist text not null default '',
  status public.song_pick_status not null default 'queued',
  ip_hash text not null check (char_length(ip_hash) between 16 and 128),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

-- 同一首歌同一时间只能有一条 queued/playing（数据库级防重）
create unique index if not exists song_picks_active_song_uidx
  on public.song_picks (song_id)
  where status in ('queued', 'playing') and song_id is not null;

-- 同一时间只能有一首 playing（数据库级兜底）
create unique index if not exists song_picks_single_playing_uidx
  on public.song_picks (status)
  where status = 'playing';

create index if not exists song_picks_queue_idx
  on public.song_picks (status, created_at, id);

create index if not exists song_picks_ip_idx
  on public.song_picks (ip_hash, created_at desc);

create index if not exists song_picks_song_played_idx
  on public.song_picks (song_id, finished_at desc)
  where status = 'played';

alter table public.song_picks enable row level security;
revoke all on table public.song_picks from anon, authenticated;
grant select, insert, update, delete on table public.song_picks to service_role;

-- ============================================================
-- 原子点歌：create_song_pick(p_song_id, p_ip_hash)
-- 返回 jsonb：{ ok, code, message, pick_id, position, queue_count, retry_after_seconds }
-- 只有 service_role 可执行；浏览器不直连数据库。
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
  v_last_pick timestamptz;
  v_played_until timestamptz;
  v_active_count integer;
  v_queued_count integer;
  v_remaining integer;
begin
  if p_song_id is null or p_ip_hash is null or char_length(p_ip_hash) < 16 then
    return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', '请求无效');
  end if;

  -- 串行化所有队列写操作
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

  if exists (
    select 1 from public.song_picks
    where song_id = p_song_id and status in ('queued', 'playing')
  ) then
    return jsonb_build_object('ok', false, 'code', 'song_in_queue', 'message', '这首歌已经在排队了');
  end if;

  if v_settings.played_block_minutes > 0 then
    select max(finished_at) into v_played_until
    from public.song_picks
    where song_id = p_song_id
      and status = 'played'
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

  insert into public.song_picks (song_id, song_title, song_artist, status, ip_hash)
  values (p_song_id, v_song.title, v_song.artist, 'queued', p_ip_hash)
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
-- 主播动作：song_pick_admin_action(p_action, p_pick_id)
-- p_action: open | close | start | finish | skip_current | skip_queued | clear_queue
-- 只有 service_role 可执行；控制台动作由 SvelteKit 服务端校验管理员后调用。
-- ============================================================
create or replace function public.song_pick_admin_action(
  p_action text,
  p_pick_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pick public.song_picks%rowtype;
  v_next public.song_picks%rowtype;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('song_pick')::bigint);

  if not exists (select 1 from public.song_pick_settings where id = 1) then
    return jsonb_build_object('ok', false, 'code', 'not_configured', 'message', '点歌台尚未配置');
  end if;

  if p_action in ('open', 'close') then
    update public.song_pick_settings
    set is_open = (p_action = 'open'), updated_at = now()
    where id = 1;
    return jsonb_build_object(
      'ok', true,
      'is_open', p_action = 'open',
      'message', case when p_action = 'open' then '直播点歌已开启' else '直播点歌已关闭：停止新点歌，已有队列保留' end
    );
  end if;

  if p_action = 'start' then
    if exists (select 1 from public.song_picks where status = 'playing') then
      return jsonb_build_object('ok', false, 'code', 'already_playing', 'message', '当前已有正在播放的歌曲，请先点「已唱完」或「跳过」');
    end if;

    if p_pick_id is null then
      select * into v_next
      from public.song_picks
      where status = 'queued'
      order by created_at asc, id asc
      limit 1;
    else
      select * into v_next
      from public.song_picks
      where id = p_pick_id and status = 'queued';
    end if;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_queued', 'message', '队列里没有可开始的歌曲');
    end if;

    update public.song_picks
    set status = 'playing', started_at = now()
    where id = v_next.id
    returning * into v_pick;

    return jsonb_build_object(
      'ok', true,
      'pick_id', v_pick.id,
      'title', v_pick.song_title,
      'artist', v_pick.song_artist,
      'message', '已开始播放：' || v_pick.song_title
    );
  end if;

  if p_action = 'finish' then
    select * into v_pick from public.song_picks where status = 'playing' limit 1 for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_playing', 'message', '当前没有正在播放的歌曲');
    end if;

    update public.song_picks
    set status = 'played', finished_at = now()
    where id = v_pick.id;

    return jsonb_build_object(
      'ok', true,
      'pick_id', v_pick.id,
      'title', v_pick.song_title,
      'message', '已标记唱完：' || v_pick.song_title || '（10 分钟内不可再点）'
    );
  end if;

  if p_action = 'skip_current' then
    select * into v_pick from public.song_picks where status = 'playing' limit 1 for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_playing', 'message', '当前没有正在播放的歌曲');
    end if;

    update public.song_picks
    set status = 'skipped', finished_at = now()
    where id = v_pick.id;

    return jsonb_build_object(
      'ok', true,
      'pick_id', v_pick.id,
      'title', v_pick.song_title,
      'message', '已跳过：' || v_pick.song_title || '（不计入已唱）'
    );
  end if;

  if p_action = 'skip_queued' then
    if p_pick_id is null then
      return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', '缺少歌曲');
    end if;

    select * into v_pick from public.song_picks where id = p_pick_id and status = 'queued' for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_queued', 'message', '这首歌已经不在排队里了');
    end if;

    update public.song_picks
    set status = 'skipped', finished_at = now()
    where id = v_pick.id;

    return jsonb_build_object(
      'ok', true,
      'pick_id', v_pick.id,
      'title', v_pick.song_title,
      'message', '已从队列移除：' || v_pick.song_title
    );
  end if;

  if p_action = 'clear_queue' then
    with moved as (
      update public.song_picks
      set status = 'skipped', finished_at = now()
      where status = 'queued'
      returning 1
    )
    select count(*) into v_count from moved;

    return jsonb_build_object(
      'ok', true,
      'removed', v_count,
      'message', case when v_count > 0 then '已清空排队（' || v_count || ' 首）' else '队列本来就是空的' end
    );
  end if;

  return jsonb_build_object('ok', false, 'code', 'bad_action', 'message', '不支持的操作');
end;
$$;

revoke all on function public.song_pick_admin_action(text, uuid) from public, anon, authenticated;
grant execute on function public.song_pick_admin_action(text, uuid) to service_role;

-- ============================================================
-- 执行后自检（可选）：应看到 1 行，is_open=false，参数为 120/20/10
-- ============================================================
-- select * from public.song_pick_settings;
