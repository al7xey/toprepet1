import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function verifyDesignCatalog(markdown) {
  const issues = [];
  const found = [...markdown.matchAll(/^- \*\*TRD-(\d{3})\*\* ([^\r\n]+)$/gm)];
  if (found.length !== 500) issues.push(`Нужно 500 записей TRD; найдено ${found.length}`);
  const used = new Set();
  for (const [i, [, number, text]] of found.entries()) {
    if (+number !== i + 1) issues.push(`Нарушена последовательность у TRD-${number}`);
    const title = text.split('. ')[0].normalize('NFKC').toLowerCase().trim();
    if (used.has(title)) issues.push(`Повтор заголовка TRD-${number}: ${title}`);
    used.add(title);
    if (!/Проверка:\s*\S/u.test(text)) issues.push(`Нет проверки у TRD-${number}`);
  }
  for (const url of ['https://recent.design/websites', 'https://designbookmark.com/', 'https://designbookmark.com/motion']) {
    if (!markdown.includes(`](${url})`)) issues.push(`Нет прямой ссылки на ${url}`);
  }
  return issues;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const issues = verifyDesignCatalog(await readFile(new URL('../DESIGN.md', import.meta.url), 'utf8'));
  if (issues.length) {
    for (const issue of issues) console.error(issue);
    process.exitCode = 1;
  } else console.log('DESIGN.md: 500 последовательных правил, у каждого есть проверка');
}
