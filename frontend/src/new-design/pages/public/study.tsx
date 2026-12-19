import { type MouseEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { StudyTopicMetadata } from '../../seo/study-metadata';
import { subjects } from '../../../entities/lesson';
import { useMutation, useQuery } from '../../api/hooks';
import { api } from '../../api';
import { useSession } from '../../api/session';
import {
  topicPath,
  type TopicSummary,
} from '../../api/study';
import { publicStudy, practicePath, resultRevision, type LibraryTopic as StudyTopic } from '../../api/public-study';
import { searchStudy } from '../../lib/search-study';
import { attemptKey, readAttempt, saveAttempt, type StudyAttempt } from '../../lib/study-attempt';
import { PublicLayout } from '../../layout/layouts';
import {
  Button,
  Card,
  CardTitle,
  ChoiceCards,
  EmptyState,
  Note,
  PageHeader,
  QueryView,
  Section,
  SelectField,
  SearchField,
  QuizScore,
} from '../../ui';
import { NotFoundBody } from './notfound';
import './study.css';

// Запоминаем ссылку в конкретной записи истории, а не позицию в изменяемом списке.
function rememberTopic(event: MouseEvent<HTMLDivElement>) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  if (!link) return;
  try {
    window.history.replaceState({ ...window.history.state, studyLink: link.href }, '');
  } catch {
    // Даже при запрете записи в историю переход должен сработать.
  }
}

type StudyNavigation = { studyIndexSubject?: string; studyIndexSearch?: string; studyFocusTopic?: string };
function studyIndexPath(subject: string, search: string) {
  const params = new URLSearchParams();
  if (subject) params.set('subject', subject);
  if (search) params.set('q', search);
  return '/learn' + (params.size ? '?' + params : '');
}
function useStudyReturn(subject: string, path: string) {
  const { state } = useLocation();
  const prior = state as StudyNavigation | null;
  const fromIndex = typeof prior?.studyIndexSubject === 'string';
  return {
    to: studyIndexPath(fromIndex ? prior.studyIndexSubject! : subject, fromIndex ? prior.studyIndexSearch ?? '' : ''),
    label: 'Все темы',
    state: fromIndex ? { studyFocusTopic: path } : undefined,
  };
}

function Topics({ topics }: { topics: TopicSummary[] }) {
  const { key, state } = useLocation();
  const navigation = useNavigationType();
  useLayoutEffect(() => {
    const returning = (state as StudyNavigation | null)?.studyFocusTopic;
    const priorLink = navigation === 'POP' ? window.history.state?.studyLink : undefined;
    if (!returning && !priorLink) return;
    const link = Array.from(document.querySelectorAll<HTMLAnchorElement>('.p-study-index a'))
      .find((item) => item.href === priorLink || (returning && item.pathname.replace(/\/$/, '') === returning));
    if (!link) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body && document.activeElement !== link) return;
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [key, navigation, state]);
  const [params, setParams] = useSearchParams();
  const available = [...new Set(topics.map((t) => t.subject))];
  const current = params.get('subject') ?? '';
  const selection = available.includes(current) ? current : '';
  const query = params.get('q') ?? '';
  const shown = searchStudy(topics, selection, query);
  const groups = [...new Set(shown.map(t => t.subject))];
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: key === 'q', preventScrollReset: true });
  }
  return (
    <>
      <div className="p-study-filters">
        <div className="p-study-search">
          <span className="label" aria-hidden="true">Поиск тестов</span>
          <SearchField label="Поиск тестов" placeholder="Например, проценты" value={query} onChange={(v) => filter('q', v)} />
        </div>
        <SelectField label="Предмет" options={[{ value: '', label: 'Все предметы' }, ...available]}
          value={selection} onChange={event => filter('subject', event.target.value)} />
      </div>
      {(query || selection) && <output className="trk-sr">Найдено тем: {shown.length}</output>}
      {!groups.length && <EmptyState icon="search" title="Таких тестов пока нет" text="Попробуйте другую тему или предмет."
        actions={<Button variant="line" onClick={() => setParams({}, { replace: true })}>Сбросить поиск</Button>} />}
      {groups.map((subject) => (
        <section key={subject} className="trh-sec p-study-subject" aria-label={subject}>
          <h3 className="trk-cardtitle">{subject}</h3>
          <div className="p-study-links p-study-index" onClickCapture={rememberTopic}>
            {shown
              .filter((t) => t.subject === subject)
              .map((t) => (
                <Button to={practicePath(t)} key={topicPath(t)} state={{ studyIndexSubject: selection, studyIndexSearch: query }} variant="line">
                  {t.title}
                </Button>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}

function TopicList() {
  const query = useQuery('study-topics', publicStudy.list);
  return (
    <div className="p-study-overview">
      <PageHeader
        title="Разобраться с заданием"
        lead="Готовые разборы и короткие тесты."
      />
      <Section title="Есть своё задание?" className="p-study-assistant" reveal={false}>
        <div className="p-study-assistant-action">
          <Button to="/assistant" variant="line">Спросить ИИ</Button>
        </div>
      </Section>
      <Section title="Разборы и тесты" className="p-study-library" reveal={false}>
        <QueryView
          query={query}
          empty={(items) =>
            items.length ? null : (
              <EmptyState
                icon="book"
                title="Пока нет опубликованных разборов"
                text="Можно сразу найти преподавателя по своему предмету."
                actions={<Button to="/teachers">К каталогу</Button>}
              />
            )
          }
        >
          {(topics) => <Topics topics={topics} />}
        </QueryView>
      </Section>
    </div>
  );
}

const noSubscription = () => () => {};

function Practice({ topic }: { topic: StudyTopic }) {
  const { quiz } = topic;
  const { user } = useSession();
  const personal = user?.role === 'student';
  const [recorded, setRecorded] = useState(false);
  const writeResult = useMutation(async (choices: number[]) =>
    api.checkStudyResult(topic.subjectKey, topic.slug, choices, await resultRevision(topic), topic.included));
  async function capture(choices: Record<number, string>) {
    if (!personal) return;
    const saved = await writeResult.run(quiz.map((_, i) => Number(choices[i])));
    setRecorded(Boolean(saved));
  }
  // Как в каталоге, на сервере и при гидратации показываем одну и ту же разметку.
  const ready = useSyncExternalStore(noSubscription, () => true, () => false);
  const [attempt, setAttempt] = useState(() => readAttempt(topic));
  const { answers, checked }: StudyAttempt = ready ? attempt : { answers: {}, checked: false };
  const revealScore = useRef(false);
  function update(attempt: StudyAttempt) {
    if (!attempt.checked) {
      setRecorded(false);
      writeResult.reset();
    }
    revealScore.current = attempt.checked;
    setAttempt(attempt);
    saveAttempt(topic, attempt);
  }
  const practice = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Пояснения раскрываются выше кнопки и могут вытолкнуть фокус за экран.
    // При возврате или обновлении не перехватываем прокрутку браузера.
    if (checked && revealScore.current) summary.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    revealScore.current = false;
  }, [checked]);
  const remaining = quiz.length - Object.keys(answers).length;
  const score = quiz.filter(
    (question, i) => answers[i] === String(question.correct),
  ).length;
  return (
    <Section title="Проверьте себя" reveal={false}>
      <div className="p-study-block p-study-practice" ref={practice}>
        {quiz.map((question, i) => {
          const ok = answers[i] === String(question.correct);
          return (
            <Card className="p-study-block" key={i}>
              {quiz.length > 1 && <span className="p-study-step">Вопрос {i + 1} из {quiz.length}</span>}
              <CardTitle>{question.prompt}</CardTitle>
              <ChoiceCards
                disabled={writeResult.pending}
                label={question.prompt}
                columns={1}
                value={answers[i] ?? null}
                options={question.options.map((title, j) => ({
                  title,
                  value: String(j),
                }))}
                onChange={(choice) => {
                  update({ answers: { ...answers, [i]: choice }, checked: false });
                }}
              />
              {checked && (
                <Note tone={ok ? 'ok' : 'bad'}>
                  {ok
                    ? 'Верно!'
                    : 'Правильный ответ: ' +
                      question.options[question.correct] +
                      '.'}{' '}
                  {question.explanation}
                </Note>
              )}
            </Card>
          );
        })}
        <div className="p-study-block p-study-summary" ref={summary}>
          <output className={checked ? 'p-study-result' : 'p-study-score'} aria-atomic="true">
            {checked ? (
              <QuizScore score={score} total={quiz.length} />
            ) : remaining ? (
              <>Осталось ответить: {remaining} из {quiz.length}</>
            ) : (
              'Все ответы выбраны. Можно проверить.'
            )}
          </output>
          {checked ? (
            <Button
              variant="line"
              disabled={writeResult.pending}
              onClick={() => {
                update({ answers: {}, checked: false });
                const first = practice.current?.querySelector<HTMLInputElement>('input[type=radio]');
                first?.focus({ preventScroll: true });
                first?.closest('fieldset')?.scrollIntoView({ block: 'start', behavior: 'instant' });
              }}
            >
              Пройти ещё раз
            </Button>
          ) : (
            <Button
              disabled={remaining > 0 || writeResult.pending}
              onClick={() => { update({ answers, checked: true }); void capture(answers); }}
            >
              Проверить
            </Button>
          )}
          {checked && personal && recorded && <Link to="/me/account#study-results">Результаты в профиле</Link>}
          {checked && personal && writeResult.error && <span role="alert">Результат не сохранён. {writeResult.error}</span>}
          {checked && personal && !recorded && !writeResult.pending && <Button size="s" variant="line" onClick={() => void capture(answers)}>Сохранить результат</Button>}
        </div>
      </div>
    </Section>
  );
}

function Article({ data }: { data: StudyTopic }) {
  const { key } = useLocation();
  const back = useStudyReturn(data.subject, topicPath(data));
  // Keep the article slug and its title out of the catalog filter. An unknown
  // subject cannot be represented by this filter, so don't guess via free text.
  const subjectSearch =
    data.subject !== 'Другой предмет' && subjects.includes(data.subject)
      ? '?' + new URLSearchParams({ subject: data.subject }).toString()
      : '';
  const tutorPath = (id: string) =>
    '/teachers/' + encodeURIComponent(id) + subjectSearch;
  return (
    <>
      <PageHeader
        title={data.title}
        lead={data.subject}
        back={back}
        center
      />
      <Card as="article" className="p-study-block">
        {data.author && <strong>Автор: {data.author}</strong>}
        <p className="p-study-text">{data.body}</p>
      </Card>
      <Practice key={key + attemptKey(data)} topic={data} />
      {(data.authorId || subjectSearch) && (
        <Section title="Нужна помощь с темой?" reveal={false}>
          <div className="p-study-links">
            {data.authorId && (
              <Button to={tutorPath(data.authorId)}>
                {data.author ? 'К автору разбора' : 'Анкета по предмету'}
              </Button>
            )}
            {subjectSearch && (
              <Button to={'/teachers/' + subjectSearch} variant="line">
                Репетиторы: {data.subject}
              </Button>
            )}
          </div>
        </Section>
      )}
    </>
  );
}

function TopicDetail({ subject, slug }: { subject: string; slug: string }) {
  const path = topicPath({ subjectKey: subject, slug });
  const back = useStudyReturn('', path);
  const [params] = useSearchParams();
  const library = params.get('practice') === 'library';
  const query = useQuery(path + (library ? '?practice=library' : ''), () => publicStudy.topic(subject, slug, library));
  if (query.status === 404)
    return (
      <>
        <StudyTopicMetadata topic={null} />
        <NotFoundBody
          title="Разбор не найден"
          action={<Button to={back.to} state={back.state}>{back.label}</Button>}
        />
      </>
    );
  return (
    <div className="p-study-topic">
      <QueryView query={query}>
        {(data) => (
          <>
            <StudyTopicMetadata topic={data} />
            <Article key={topicPath(data)} data={data} />
          </>
        )}
      </QueryView>
    </div>
  );
}

export default function StudyPage() {
  const { subject, topic } = useParams();
  return (
    <PublicLayout tight>
      {subject && topic ? (
        <TopicDetail subject={subject} slug={topic} />
      ) : (
        <TopicList />
      )}
    </PublicLayout>
  );
}
