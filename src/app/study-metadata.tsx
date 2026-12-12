import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { topicPath, type StudyTopic } from '../new-design/api/study';

export const studyIndexInfo = {
  title: 'Разборы заданий и короткие тесты по школьным предметам — TopRepet',
  description:
    'Выберите школьный предмет и тему, прочитайте разбор задания и проверьте себя коротким тестом.',
};

export function StudyTopicMetadata({ topic }: { topic: StudyTopic | null }) {
  const { pathname } = useLocation();
  useEffect(() => {
    const title = topic
      ? `${topic.title}: разбор и тест — TopRepet`
      : 'Разбор не найден — TopRepet';
    const description = topic
      ? `${topic.subject}. ${topic.body.replace(/\s+/gu, ' ').trim()}`.slice(
          0,
          170,
        )
      : 'Этот разбор недоступен. Выберите тему в списке разборов TopRepet.';
    const url = new URL(
      topic ? topicPath(topic) + '/' : pathname.replace(/\/+$/, '') + '/',
      'https://toprepet.ru',
    );
    const indexable = Boolean(topic?.author && import.meta.env.VITE_API_URL);
    document.title = title;
    function setMeta(name: string, value: string) {
      const attribute = name.startsWith('og:') ? 'property' : 'name';
      let tag = document.head.querySelector<HTMLMetaElement>(
        `meta[${attribute}="${name}"]`,
      );
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attribute, name);
        document.head.append(tag);
      }
      tag.content = value;
    }
    setMeta('description', description);
    setMeta(
      'robots',
      indexable ? 'index,follow,max-image-preview:large' : 'noindex,follow',
    );
    setMeta('og:title', title);
    setMeta('og:description', description);
    setMeta('og:type', topic ? 'article' : 'website');
    setMeta('og:url', url.href);
    setMeta('twitter:title', title);
    setMeta('twitter:description', description);
    const existing = document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (!indexable) {
      existing?.remove();
      return;
    }
    const canonical = existing ?? document.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = url.href;
    if (!existing) document.head.append(canonical);
  }, [pathname, topic]);
  return null;
}
