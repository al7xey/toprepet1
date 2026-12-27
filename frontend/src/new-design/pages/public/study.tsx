import {StartGuestSave,ConfirmGuestSave} from './guest-result';
import {ShareStudyTest,TestRecommendationResult} from '../../ui/test-recommendation';
import { homeQuery } from '../../lib/home-query';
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
  Icon,
  Note,
  PageHeader,
  QueryView,
  Section,
  SearchField,
  QuizScore,
} from '../../ui';
import { Dropdown } from '../../ui/filters';
import { DisclosureSummary } from '../../ui/disclosure';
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

function Topics({ topics, incomplete, loading, reload }: { topics: TopicSummary[]; incomplete: boolean; loading: boolean; reload: () => void }) {
  const { key, state } = useLocation();
  const navigation = useNavigationType();
  useLayoutEffect(() => {
    const returning = (state as StudyNavigation | null)?.studyFocusTopic;
    const priorLink = navigation === 'POP' ? window.history.state?.studyLink : undefined;
    if (!returning && !priorLink) return;
    const link = Array.from(document.querySelectorAll<HTMLAnchorElement>('.p-study-index a'))
      .find((item) => item.href === priorLink || (returning && item.dataset.studyPath === returning));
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
  // During a temporary outage the current subject might exist only on the server.
  // Keep the user's filter instead of silently showing unrelated bundled topics.
  if (incomplete && current && !available.includes(current)) available.push(current);
  const selection = current;
  const unknownSubject = !!current && !available.includes(current);
  if (unknownSubject) available.push(current);
  const entry = homeQuery(state);
  const query = params.get('q') ?? entry;
  useLayoutEffect(() => {
    // The topic entered on the home page is a real search filter. Preserve it
    // in the same URL state as ordinary searches so changing the subject,
    // reloading, and returning from a test cannot silently clear it.
    if (!entry || params.has('q')) return;
    const next = new URLSearchParams(params);
    next.set('q', entry);
    setParams(next, { replace: true, preventScrollReset: true });
  }, [entry, params, setParams]);
  const shown = searchStudy(topics, selection, query);
  const groups = [...new Set(shown.map(t => t.subject))];
  function resetFilters() {
    const next = new URLSearchParams(params);
    next.delete('subject'); next.delete('q');
    setParams(next, { replace: true, preventScrollReset: true });
  }
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: key === 'q', preventScrollReset: true });
  }
  return (
    <>
      <div className="p-study-filters">
        <div className="p-study-search">
          <span className="label" aria-hidden="true">Поиск по темам</span>
          <SearchField label="Поиск по темам" placeholder="Например, проценты" value={query} onChange={(v) => filter('q', v)} />
        </div>
        <div className="p-study-subject-filter">
          <span className="label" aria-hidden="true">Предмет</span>
          <Dropdown label="Предмет" placeholder="Все предметы" allLabel="Все предметы" value={selection || null}
            options={available.map(subject => ({ value: subject, label: subject }))}
            onChange={(subject) => filter('subject', subject ?? '')} />
        </div>
      </div>
      {incomplete && <Note tone="plain" action={<Button variant="line" size="s" disabled={loading} onClick={reload}>Повторить</Button>}>
        <output>{loading ? 'Проверяем доступность тем…' : 'Доступны только встроенные темы. Остальные временно недоступны.'}</output>
      </Note>}
      {(query || selection) && <output className="p-study-result-count">{incomplete ? 'Найдено встроенных тем' : 'Найдено тем'}: {shown.length}</output>}
      {!groups.length && (!incomplete || !!query || !!selection) && <EmptyState icon="search" title={incomplete ? 'Среди доступных тем совпадений нет' : 'Темы не найдены'}
        text={unknownSubject ? 'Для этого предмета пока нет опубликованных тестов.' : undefined}
        actions={<>{unknownSubject || !query
          ? <Button variant="line" onClick={() => filter('subject', '')}>Все предметы</Button>
          : <Button variant="line" onClick={() => filter('q', '')}>Сбросить поиск</Button>}{query && selection && <Button variant="line" onClick={resetFilters}>Сбросить фильтры</Button>}</>} />}
      {groups.map((subject) => (
        <section key={subject} className="trh-sec p-study-subject" aria-label={subject}>
          <h2 className="trk-cardtitle" aria-label={subject}><span>{subject}</span> <small className="study-group-count" aria-label={'Тем: ' + shown.filter(t => t.subject === subject).length}>{shown.filter(t => t.subject === subject).length}</small></h2>
          <div className="p-study-links p-study-index" onClickCapture={rememberTopic}>
            {shown
              .filter((t) => t.subject === subject)
              .map((t) => (
                <Link to={practicePath(t)} data-study-path={topicPath(t)} key={topicPath(t)} state={{ studyIndexSubject: selection, studyIndexSearch: query }}>
                  <span className="study-topic-link-title">{t.title}</span><Icon name="right" size={17} />
                </Link>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}

function TopicList() {
  const query = useQuery('study-topics', publicStudy.listWithAvailability);
  const { search } = useLocation();
  return (
    <div className="p-study-overview">
      <PageHeader title="Тестирование" lead="Выберите тему, прочитайте разбор и проверьте себя." actions={<Button to="/assistant" state={{ studySearch: search }} size="s" variant="line">Спросить ИИ</Button>} />
      <div className="trh-sec p-study-library">
        <QueryView
          query={query}
          empty={({ topics, incomplete }) =>
            topics.length || incomplete ? null : (
              <EmptyState
                icon="book"
                title="Пока нет опубликованных тестов"
                text="Можно сразу найти преподавателя по своему предмету."
                actions={<Button to="/teachers">К каталогу</Button>}
              />
            )
          }
        >
          {({ topics, incomplete }) => <Topics topics={topics} incomplete={incomplete} loading={query.loading} reload={query.reload} />}
        </QueryView>
      </div>
    </div>
  );
}

const noSubscription = () => () => {};
const emptyAttempt: StudyAttempt = { answers: {}, checked: false };

function Practice({ topic }: { topic: StudyTopic }) {
  const { user } = useSession();
  const owner = user?.id ?? null;
  // Гостевая и личная попытки не подменяют друг друга при выходе или смене аккаунта.
  return <PracticeAttempt key={owner ?? 'guest'} topic={topic} owner={owner} personal={user?.role === 'student'} />;
}

function PracticeAttempt({ topic, owner, personal }: { topic: StudyTopic; owner: string | null; personal: boolean }) {
  const { quiz } = topic;
  const { key: routeKey } = useLocation();
  const writeResult = useMutation(async (choices: number[],attemptId:string) =>
    api.checkStudyResult(topic.subjectKey, topic.slug, choices, await resultRevision(topic), topic.included,attemptId));
  async function capture(attempt: StudyAttempt) {
    if (!personal) return false;
    const attemptId=attempt.attemptId??crypto.randomUUID();
    if(!attempt.attemptId){attempt={...attempt,attemptId};setDraft(attempt);saveAttempt(topic,attempt,owner,routeKey);}
    const saved = await writeResult.run(quiz.map((_, i) => Number(attempt.answers[i])),attemptId);
    if (!saved) return false;
    const accepted = { ...attempt, recorded: true as const };
    setDraft(accepted);
    saveAttempt(topic, accepted, owner, routeKey);return true;
  }
  // Для сервера и первого прохода гидратации не читаем личные данные истории.
  const ready = useSyncExternalStore(noSubscription, () => true, () => false);
  const [draft, setDraft] = useState(() => readAttempt(topic, owner));
  const { answers, checked, step = 0, recorded } = ready ? draft : emptyAttempt;
  const prompt = useRef<HTMLLegendElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const focusAfterUpdate = useRef(false);

  const pointerChoice = useRef<HTMLInputElement | null>(null);
  // WebKit can move a radio's keyboard focus with arrows without setting
  // :focus-visible on the new input. Track modality only in this question.
  const [keyboardChoice, setKeyboardChoice] = useState(false);

  function choose(choice: string) {
    const picked = pointerChoice.current;
    pointerChoice.current = null;
    update({ answers: { ...answers, [step]: choice }, checked: false, step });
    if (!picked || picked.value !== choice || !matchMedia('(max-height: 480px)').matches) return;
    // Wait for the committed radio change and the browser's own focus scroll.
    // Label click capture can run before WebKit has applied either of them.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (picked.isConnected && picked.checked) {
        navigation.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    }));
  }

  function update(attempt: StudyAttempt, moveFocus = false) {
    focusAfterUpdate.current = moveFocus;
    setDraft(attempt);
    saveAttempt(topic, attempt, owner, routeKey);
  }

  useLayoutEffect(() => {
    // Только по действию в тесте: при входе на страницу разбор остаётся видимым.
    if (!focusAfterUpdate.current) return;
    focusAfterUpdate.current = false;
    const target = checked ? result.current : prompt.current;
    target?.focus({ preventScroll: true });
    target?.closest('.p-study-question, .p-study-summary')?.scrollIntoView({
      block: 'start', behavior: 'instant',
    });
  }, [checked, step]);

  const [mistakesOnly, setMistakesOnly] = useState(false);
  const [confirmRetake, setConfirmRetake] = useState(false);
  const mistakeCount = quiz.filter((item, i) => answers[i] !== String(item.correct)).length;
  const question = quiz[step];
  if (!question) return null;
  const total = quiz.length;
  const firstSkipped = quiz.findIndex((_, i) => answers[i] === undefined);
  const answered = Object.keys(answers).length;
  const last = step === total - 1;
  const complete = firstSkipped === -1;
  const moveTo = (i: number) => {
    if(i===step){prompt.current?.focus({preventScroll:true});prompt.current?.closest('.p-study-question')?.scrollIntoView({block:'start',behavior:'instant'});return;}
    update({ answers, checked: false, step: i }, true);
  };
  const submitQuiz = () => {
    if (!complete || checked) return;
    if (!owner) void api.recordJourneyValue?.('guest_quiz_result');
    const attempt = { answers, checked: true, step, attemptId: crypto.randomUUID() };
    update(attempt, true);
    void capture(attempt);
  };

  return (
    <Section title="Проверьте себя" reveal={false}>
      <div id="study-quiz" tabIndex={-1} className="p-study-block p-study-practice">
        {personal&&<ConfirmGuestSave topic={topic} pending={writeResult.pending} save={(answers,attemptId)=>capture({answers,attemptId,checked:true,step:quiz.length-1})}/>}
        {personal&&!checked&&writeResult.error&&<p role="alert">{writeResult.error}</p>}
        {!checked ? (
          <Card className="p-study-block p-study-question">
            <div className="p-study-progress">
              <span className="p-study-step">{`Вопрос ${step + 1} из ${total}`}</span>
              <span className="p-study-progress-count">{`Ответы: ${answered} из ${total}`}</span>
              <progress max={total} value={answered} aria-label="Ответы в тесте" />
            </div>
            <div
              data-study-keyboard={keyboardChoice || undefined}
              onPointerDownCapture={event => {
                setKeyboardChoice(false);
                const control = event.target instanceof Element ? event.target.closest('label')?.control : null;
                pointerChoice.current = control instanceof HTMLInputElement ? control : null;
              }}
              onPointerCancelCapture={() => { pointerChoice.current = null; }}
              onKeyDownCapture={() => { setKeyboardChoice(true); pointerChoice.current = null; }}
            >
              <ChoiceCards
                key={step}
                glass
                label={question.prompt}
                legendRef={prompt}
                columns={1}
                value={answers[step] ?? null}
                options={question.options.map((title, j) => ({ title, value: String(j) }))}
                onChange={choose}
              />
            </div>

            <div ref={navigation} className={'p-study-navigation' + (complete && !last ? ' p-study-ready-navigation' : '')}>
              <Button variant="line" disabled={step === 0} onClick={() => moveTo(step - 1)}>Назад</Button>
              {!last && (
                <Button variant={complete ? 'line' : 'primary'} onClick={() => moveTo(step + 1)}>{answers[step] === undefined ? 'Пропустить' : 'Далее'}</Button>
              )}
              {(last || complete) && <Button variant={complete ? 'primary' : 'line'} disabled={!complete} onClick={submitQuiz}>Сдать тест</Button>}
            </div>
            {last && firstSkipped !== -1 && (
              <div className="p-study-navigation-help">
                <span>Осталось ответить: {total - answered} из {total}</span>
                {firstSkipped < step && (
                  <Button aria-label="К пропущенному вопросу" onClick={() => moveTo(firstSkipped)}>К вопросу {firstSkipped + 1}</Button>
                )}
              </div>
            )}
            <details className="study-question-jump"><DisclosureSummary>Номера вопросов</DisclosureSummary><nav className="study-question-map" aria-label="Номера вопросов">
              {quiz.map((_, index) => <button key={index} type="button" aria-label={`Вопрос ${index + 1}${answers[index] !== undefined ? ', есть ответ' : ''}`} aria-current={index === step ? 'step' : undefined} data-answered={answers[index] !== undefined || undefined} onClick={() => moveTo(index)}>{index + 1}</button>)}
            </nav></details>
          </Card>
        ) : (
          <>
            <Card className="p-study-block p-study-summary">
              <h3 ref={result} tabIndex={-1} className="trk-cardtitle">Результат теста</h3>
              <output className="p-study-result">
                <QuizScore
                  score={quiz.filter((item, i) => answers[i] === String(item.correct)).length}
                  total={total}
                />
              </output>
              <TestRecommendationResult topic={topic}/>
              {!owner&&api.studyAttempts&&<StartGuestSave topic={topic} choices={quiz.map((_,i)=>Number(answers[i]))} attemptId={draft.attemptId??crypto.randomUUID()}/>}
              <Button variant="line" disabled={writeResult.pending} onClick={() => {
                if (personal && !recorded && !confirmRetake) { setConfirmRetake(true); return; }
                writeResult.reset();
                setConfirmRetake(false);
                setMistakesOnly(false);
                update(emptyAttempt, true);
              }}>{confirmRetake && !recorded ? 'Начать заново' : 'Пройти ещё раз'}</Button>
              {confirmRetake && !recorded && <div className="p-study-retake-confirm"><output>Результат еще не сохранен. Новая попытка заменит эти ответы.</output><Button variant="line" size="s" onClick={() => setConfirmRetake(false)}>Остаться</Button></div>}
              {personal && writeResult.pending && <output className="p-study-saving" aria-live="polite">Сохраняем результат…</output>}
              {personal && recorded && <Link to="/me/account#study-results">Результаты в профиле</Link>}
              {personal && writeResult.error && <span role="alert">Результат не сохранён. {writeResult.error}</span>}
              {personal && !recorded && !writeResult.pending && (
                <Button size="s" variant="line" onClick={() => void capture(draft)}>Сохранить результат</Button>
              )}
            </Card>
            <details className="p-study-review">
              <DisclosureSummary><span>Разбор ответов</span> <small className="study-review-count">{mistakeCount ? 'Ошибок: ' + mistakeCount : 'Без ошибок'}</small></DisclosureSummary>
              {mistakeCount > 0 && mistakeCount < total && <label className="p-study-review-filter">
                <input type="checkbox" checked={mistakesOnly} onChange={event => setMistakesOnly(event.target.checked)} />
                Только ошибки ({mistakeCount})
              </label>}
              <ol className="p-study-review-list">
                {quiz.map((item, i) => {
                  const picked = Number(answers[i]);
                  const ok = picked === item.correct;
                  if (mistakesOnly && ok) return null;
                  return (
                    <li key={i} value={i + 1}>
                      <span className="p-study-review-number">Вопрос {i + 1} из {total}</span>
                      <CardTitle>{item.prompt}</CardTitle>
                      <p className="p-study-review-picked">Ваш ответ: {item.options[picked]}</p>
                      <Note tone={ok ? 'ok' : 'bad'}>
                        {ok ? 'Верно!' : 'Правильный ответ: ' + item.options[item.correct] + '.'}{' '}
                        {item.explanation}
                      </Note>
                    </li>
                  );
                })}
              </ol>
              <Button variant="line" size="s" onClick={() => { result.current?.focus({preventScroll:true}); result.current?.scrollIntoView({block:'center'}); }}>К результату</Button>
            </details>
          </>
        )}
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
        {data.quiz.length > 0 && <div className="study-article-entry"><span>Вопросов в тесте: {data.quiz.length}</span><Button variant="line" size="s" onClick={() => {const target=document.getElementById('study-quiz');target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});}}>К вопросам</Button></div>}
        {data.author && <strong>Автор: {data.author}</strong>}
        <p className="p-study-text">{data.body}</p>
      </Card>
      <ShareStudyTest key={key} topic={data}/>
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
          recovery={back}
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
