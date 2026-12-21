const KEY = 'toprepet-guest-assistant-cooldown-v1';
const UNKNOWN_WAIT = 60_000; // Local pause before a manual retry, not a server reset time.
export type GuestCooldown = { until: number; known: boolean };

export function readCooldown(now = Date.now()): GuestCooldown | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return saved && Number.isSafeInteger(saved.until) && saved.until > now &&
      saved.until <= 8.64e15 && typeof saved.known === 'boolean' ? { until: saved.until, known: saved.known } : null;
  } catch { return null; }
}

export function startCooldown(retryAt?: number): GuestCooldown | null {
  const now = Date.now();
  const cooldown = { until: retryAt ?? now + UNKNOWN_WAIT, known: retryAt !== undefined };
  if (cooldown.until <= now) return null;
  try { sessionStorage.setItem(KEY, JSON.stringify(cooldown)); } catch { /* Still applies in memory. */ }
  return cooldown;
}

export function cooldownMessage({ until, known }: GuestCooldown): string {
  if (!known) return 'Лимит запросов исчерпан. Сервис не указал время сброса. Кнопка отправки станет доступна через минуту.';
  const date = new Date(until);
  const localTime = date.toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  return 'Лимит запросов исчерпан. Можно попробовать снова после ' + localTime + ' по вашему времени.';
}
