import { ApiError } from './contract';

export interface TopicSummary {
  subject: string;
  subjectKey: string;
  slug: string;
  title: string;
}
export interface StudyResult extends TopicSummary {
  score: number;
  total: number;
  checkedAt: string;
  bundled?: boolean;
}

export interface Question {
  prompt: string;
  options: string[];
  correct: number;
  explanation: string;
}
export interface StudyTopic extends TopicSummary {
  body: string;
  author: string | null;
  authorId: string | null;
  related: { id: string; name: string }[];
  quiz: Question[];
  quizRevision?: string;
}

export const STUDY_TOPIC_LIMIT = 20;

export function studyTopicKey(topic: Pick<TopicSummary, 'subjectKey' | 'slug'>) {
  return topic.subjectKey + '/' + topic.slug;
}

export function topicPath(topic: Pick<TopicSummary, 'subjectKey' | 'slug'>) {
  return '/learn/' + studyTopicKey(topic);
}

export function studyTopicsForSubjects(
  topics: readonly TopicSummary[],
  subjects: readonly string[],
) {
  return topics.filter((topic) => subjects.includes(topic.subject));
}


const base = import.meta.env.VITE_API_URL?.replace(/\/$/, '');
const demo =
  import.meta.env.DEV ||
  import.meta.env.MODE === 'demo' ||
  import.meta.env.VITE_API_MODE === 'demo';

// Public read-only content: no session, no analytics payload, no AI dependency.
async function get<T>(path: string): Promise<T> {
  const response = await fetch(base + path, {
    credentials: 'omit',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw new ApiError('Не удалось загрузить разбор.', response.status);
  return response.json();
}

async function drafts() {
  if (!demo) throw new Error('API URL is required outside demo mode');
  return (await import('./study-examples')).examples;
}

export const studyApi = {
  async list(): Promise<TopicSummary[]> {
    if (base) return get('/learn');
    return (await drafts()).map(({ subject, subjectKey, slug, title }) => ({
      subject,
      subjectKey,
      slug,
      title,
    }));
  },
  async topic(subjectKey: string, slug: string): Promise<StudyTopic> {
    const missing = new ApiError('Разбор не найден', 404);
    if (![subjectKey, slug].every((s) => /^[\w-]{1,50}$/.test(s)))
      throw missing;
    if (base) return get(topicPath({ subjectKey, slug }));
    const topic = (await drafts()).find(
      (t) => t.subjectKey === subjectKey && t.slug === slug,
    );
    if (!topic) throw missing;
    return topic;
  },
};
