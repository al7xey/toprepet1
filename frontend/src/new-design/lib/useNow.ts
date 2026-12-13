import { useSyncExternalStore } from 'react';

/** Расписание задаётся с точностью до минуты. На сервере (пререндер) — время сборки. */
const listeners = new Set<() => void>();
let now = Date.now();
let timer: ReturnType<typeof setTimeout> | undefined;

function tick() {
  clearTimeout(timer);
  now = Date.now();
  // Отсчёт от открытия страницы оставлял перенос доступным почти минуту после начала урока.
  timer = setTimeout(tick, 60_000 - (now % 60_000));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    tick();
    document.addEventListener('visibilitychange', tick);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      timer = undefined;
      document.removeEventListener('visibilitychange', tick);
    }
  };
}

export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now, () => now);
}
