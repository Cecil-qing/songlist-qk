import { pickTitleKey } from '$lib/danmaku';
import type { PickMeState } from '$lib/pick-types';

export type PickButtonKind = 'closed' | 'current' | 'queued' | 'played' | 'cooldown' | 'full' | 'available';

export interface PickButtonState {
  kind: PickButtonKind;
  label: string;
  disabled: boolean;
  title: string;
}

/** 倒计时：MM:SS（向上取整，避免还剩 0.2 秒时显示 00:00 却仍不可点） */
export const formatPickClock = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

/** 已过时间 / 等待时间：MM:SS（向下取整） */
export const formatPickElapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

export const getPickCooldownMs = (state: PickMeState, nowMs: number) => {
  if (!state.cooldownUntil) {
    return 0;
  }

  return Math.max(0, Date.parse(state.cooldownUntil) - nowMs);
};

export const getPickButtonState = (
  song: { id: string; title: string },
  state: PickMeState,
  nowMs: number
): PickButtonState => {
  const titleKey = pickTitleKey(song.title);
  const sameSong = (item: { songId: string; titleKey: string }) =>
    (item.songId && item.songId === song.id) || item.titleKey === titleKey;

  if (!state.isOpen) {
    return { kind: 'closed', label: '未开播', disabled: true, title: '当前未开播，暂不接受点歌' };
  }

  if (state.current && sameSong(state.current)) {
    return { kind: 'current', label: '正在唱', disabled: true, title: '这首歌正在唱' };
  }

  const queued = state.queue.find((item) => sameSong(item));

  if (queued) {
    return {
      kind: 'queued',
      label: `排队中 · 第 ${queued.position} 位`,
      disabled: true,
      title: '这首歌已经在排队中'
    };
  }

  const playedBlock = state.playedBlocks.find((item) => {
    if (item.songId && item.songId === song.id) {
      return true;
    }

    return item.titleKey === titleKey;
  });
  const playedRemaining = playedBlock ? Date.parse(playedBlock.until) - nowMs : 0;

  if (playedRemaining > 0) {
    return {
      kind: 'played',
      label: `已唱过 ${formatPickClock(playedRemaining)}`,
      disabled: true,
      title: '刚唱过，10 分钟内不可再点'
    };
  }

  const cooldownRemaining = getPickCooldownMs(state, nowMs);

  if (cooldownRemaining > 0) {
    return {
      kind: 'cooldown',
      label: `冷却 ${formatPickClock(cooldownRemaining)}`,
      disabled: true,
      title: '同一 IP 两次点歌需间隔 2 分钟'
    };
  }

  if (state.queueCount >= state.queueLimit) {
    return {
      kind: 'full',
      label: '队列已满',
      disabled: true,
      title: `队列已满（${state.queueLimit} 首）`
    };
  }

  return { kind: 'available', label: '点歌', disabled: false, title: '点歌：加入点歌台队列' };
};
