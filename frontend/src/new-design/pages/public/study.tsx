import { useLayoutEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { StudyTopicMetadata } from '../../seo/study-metadata';
import { subjects } from '../../../entities/lesson';
import { useQuery } from '../../api/hooks';
import {
  studyApi,
  topicPath,
  type StudyTopic,
  type TopicSummary,
  type Question,
} from '../../api/study';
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
} from '../../ui';
import { NotFoundBody } from './notfound';
import './study.css';

function Topics({ topics }: { topics: TopicSummary[] }) {
  const [params, setParams] = useSearchParams();
  const available = [...new Set(topics.map((t) => t.subject))];
  const current = params.get('subject') ?? '';
  const selection = available.includes(current) ? current : '';
  return (
    <>
      <SelectField
        label="Предмет"
        options={[{ value: '', label: 'Все предметы' }, ...available]}
        value={selection}
        onChange={(event) =>
          setParams(event.target.value ? { subject: event.target.value } : {})
        }
      />
      {(selection ? [selection] : available).map((subject) => (
        <Section title={subject} key={subject} reveal={false}>
          <div className="p-study-links p-study-index">
            {topics
              .filter((t) => t.subject === subject)
              .map((t) => (
                <Button to={topicPath(t)} key={topicPath(t)} variant="line" iconAfter="arrow">
                  {t.title}
                </Button>
              ))}
          </div>
        </Section>
      ))}
    </>
  );
}

function TopicList() {
  const query = useQuery('study-topics', studyApi.list);
  return (
    <>
      <PageHeader
        title="Разобраться с заданием"
        lead="Выберите тему, посмотрите пример и проверьте себя."
        back={{ to: '/', label: 'На главную' }}
      />
      <Section title="Есть своё задание?" lead="ИИ доступен после входа. Готовые разборы и тесты открыты всем." className="p-study-block" reveal={false}>
        <Button to="/assistant" variant="warm">
          Спросить ИИ по фото
        </Button>
      </Section>
      <Section title="Разборы и тесты" reveal={false}>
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
    </>
  );
}

function Practice({ quiz }: { quiz: Question[] }) {
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [checked, setChecked] = useState(false);
  const practice = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Пояснения раскрываются выше кнопки и могут вытолкнуть фокус за экран.
    if (checked) summary.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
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
                label={question.prompt}
                columns={1}
                value={answers[i] ?? null}
                options={question.options.map((title, j) => ({
                  title,
                  value: String(j),
                }))}
                onChange={(choice) => {
                  setAnswers({ ...answers, [i]: choice });
                  setChecked(false);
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
          <output className="p-study-score" aria-atomic="true">
            {checked ? (
              <strong>Верных ответов: {score} из {quiz.length}</strong>
            ) : remaining ? (
              <>Осталось ответить: {remaining} из {quiz.length}</>
            ) : (
              'Все ответы выбраны. Можно проверить.'
            )}
          </output>
          {checked ? (
            <Button
              variant="line"
              onClick={() => {
                setAnswers({});
                setChecked(false);
                const first = practice.current?.querySelector<HTMLInputElement>('input[type=radio]');
                first?.focus({ preventScroll: true });
                first?.closest('fieldset')?.scrollIntoView({ block: 'center', behavior: 'instant' });
              }}
            >
              Пройти ещё раз
            </Button>
          ) : (
            <Button
              disabled={remaining > 0}
              onClick={() => setChecked(true)}
            >
              Проверить
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}

function Article({ data }: { data: StudyTopic }) {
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
        back={{
          to: '/learn?subject=' + encodeURIComponent(data.subject),
          label: 'Все темы',
        }}
      />
      <Card as="article" className="p-study-block">
        {data.author ? (
          <strong>Автор: {data.author}</strong>
        ) : (
          <Note>Демонстрационный пример. Не проверен преподавателем.</Note>
        )}
        <p className="p-study-text">{data.body}</p>
      </Card>
      <Practice quiz={data.quiz} />
      {(data.authorId || subjectSearch) && (
        <Section title="Нужна помощь с темой?" reveal={false}>
          <div className="p-study-links">
            {data.authorId && (
              <Button to={tutorPath(data.authorId)}>
                {data.author ? 'К автору разбора' : 'К тестовой анкете'}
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
  const query = useQuery(topicPath({ subjectKey: subject, slug }), () =>
    studyApi.topic(subject, slug),
  );
  if (query.status === 404)
    return (
      <>
        <StudyTopicMetadata topic={null} />
        <NotFoundBody
          title="Разбор не найден"
          action={<Button to="/learn">Все темы</Button>}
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
