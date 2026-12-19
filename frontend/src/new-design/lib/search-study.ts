import type { TopicSummary } from '../api/study';

const normalize = (s: string) => s.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
export function searchStudy(topics: TopicSummary[], subject: string, query: string) {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  return topics.filter(t =>
    (!subject || t.subject === subject) && tokens.every(term => normalize(t.subject + ' ' + t.title).includes(term)));
}
