import { ApiError } from './contract';
import { studyApi, studyTopicKey, topicPath, type StudyTopic, type TopicSummary } from './study';

type Entry<T> = T & { included?: true };
export type LibraryTopic = Entry<StudyTopic>;
type LibrarySummary = Entry<TopicSummary>;

const bundledBank = async () => (await import('./study-examples')).examples;
const isUnavailable = (error: unknown) =>
  error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError') ||
  (error instanceof ApiError && [500, 502, 503, 504].includes(error.status));
const summary = ({ subject, subjectKey, slug, title }: TopicSummary) => ({ subject, subjectKey, slug, title });
// Matches the version of canonical fixture answers verified by Django (compact UTF-8 JSON, sorted keys).
// Called only for a save; reading and grading do not require a secure context or Web Crypto.
export async function resultRevision(topic: LibraryTopic): Promise<string | undefined> {
  if (!topic.included) return topic.quizRevision;
  if (!globalThis.crypto?.subtle) throw new ApiError('Откройте сайт через HTTPS для сохранения результата.');
  const canonical = JSON.stringify(topic.quiz.map(({ correct, explanation, options, prompt }) => ({ correct, explanation, options, prompt })));
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}

export const practicePath = (topic: LibrarySummary) => topicPath(topic) + (topic.included ? '?practice=library' : '');

// The local bank is educational content only. Never supply mock account information,
// author attribution, unlisted remote works or a successful write when the API fails.
export function createPublicStudy(remote = studyApi, included = bundledBank) {
  async function localTopic(subject: string, slug: string) {
    return (await included()).find(t => t.subjectKey === subject && t.slug === slug);
  }
  async function listWithAvailability() {
    let live: TopicSummary[];
    let incomplete = false;
    try { live = await remote.list(); }
    catch (error) {
      // A static host may serve an HTML shell (200) or have no collection route (404).
      // This is intentional library-only mode, not a transient service failure.
      const missingCollection = (error instanceof ApiError && error.status === 404) || error instanceof SyntaxError;
      if (!isUnavailable(error) && !missingCollection) throw error;
      incomplete = !missingCollection;
      live = [];
    }
    const keys = new Set(live.map(studyTopicKey));
    const topics: LibrarySummary[] = [...live, ...(await included()).filter(t => !keys.has(studyTopicKey(t))).map(t => ({ ...summary(t), included: true as const }))];
    return { topics, incomplete };
  }
  return {
    listWithAvailability,
    async list(): Promise<LibrarySummary[]> {
      return (await listWithAvailability()).topics;
    },
    async topic(subject: string, slug: string, library = false): Promise<LibraryTopic> {
      if (![subject, slug].every(s => /^[\w-]{1,50}$/.test(s))) throw new ApiError('Разбор не найден', 404);
      if (library) {
        const local = await localTopic(subject, slug);
        if (!local) throw new ApiError('Разбор не найден', 404);
        return { ...local, included: true };
      }
      try { return await remote.topic(subject, slug); }
      catch (error) {
        if (!isUnavailable(error)) throw error;
        const local = await localTopic(subject, slug);
        if (!local) throw error; // No bundled copy: retain retry, not a fictional 404.
        return { ...local, included: true };
      }
    },
  };
}

export const publicStudy = createPublicStudy();
