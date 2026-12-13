/** Расстояние Левенштейна между двумя короткими строками. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

const norm = (value: string) => value.toLowerCase().replaceAll('ё', 'е').trim().replace(/\s+/g, ' ');

/** Ближайший предмет к запросу с опечаткой: «информатка» → «Информатика». Пусто, если ничего похожего нет. */
export function suggestSubject(query: string, subjects: readonly string[]): string | null {
  const q = norm(query);
  // Exact multi-word subjects must win before fuzzy matching their first word.
  if (q.length < 4 || subjects.some((subject) => norm(subject) === q)) return null;
  let best: { subject: string; score: number } | null = null;
  for (const subject of subjects) {
    const words = norm(subject).split(/\s+/);
    for (const word of [norm(subject), ...words]) {
      if (word.length < 4) continue;
      const score = distance(q.slice(0, word.length + 1), word);
      const limit = word.length >= 8 ? 3 : 2;
      if (score <= limit && score > 0 && (!best || score < best.score)) best = { subject, score };
    }
  }
  return best?.subject ?? null;
}
