import { DesktopLens } from '../../ui/desktop-lens';
import { useLiquidLens } from '../../ui/liquid-lens';
import { ChatPreview, StatCard } from '../../ui/motion';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { rememberEntry } from '../../lib/contact-entry';
import { Link, useHref, useNavigate } from 'react-router-dom';
import { api, staticTutors } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, Icon, Section } from '../../ui';
import { CatalogArrow, TutorShowcase } from '../../ui/tutor-showcase';
import { HomePlanPreview } from '../shared/plan-preview';
import { HOW_STEPS, STUDENT_FAQ } from './content';
import './sky-home.css';
import '../../ux-public-paths.css';


const noSubscription = () => () => {};
const POPULAR_SUBJECTS = ['Математика', 'Английский язык', 'Информатика', 'Русский язык', 'Физика', 'Химия'] as const;
const GOAL_FORMATS = [
  { icon: 'target', title: 'Подготовиться к ЕГЭ', text: '10–11 класс', to: '/teachers?query=ЕГЭ' },
  { icon: 'school', title: 'Подготовиться к ОГЭ', text: '8–9 класс', to: '/teachers?query=ОГЭ' },
  { icon: 'book', title: 'Подтянуть школьный предмет', text: '1–11 класс', to: '/teachers' },
  { icon: 'globe', title: 'Разговорный английский', text: 'Практика языка', to: '/teachers?subject=Английский+язык' },
] as const;
const AI_DEMO_MESSAGES = [
  { mine: true, text: 'Как быстро найти 15% от 240?', time: '18:04' },
  { text: 'Разложим 15% на 10% + 5%. 10% от 240 — это 24, а 5% — половина, то есть 12. Итого: 24 + 12 = 36.', time: '18:04' },
  { mine: true, text: 'Понятно! А можно подобрать репетитора к ОГЭ?', time: '18:05' },
  { text: 'Конечно — покажу проверенных преподавателей по математике с бесплатным знакомством.', time: '18:05' },
];
const STUDY_QUICK_LINKS = ['Математика', 'Информатика', 'Английский язык', 'Русский язык', 'Физика'] as const;

export default function HomePage() {
  const [input, setInput] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const ready = useSyncExternalStore(noSubscription, () => true, () => false);
  const context = { homeQuery: input.trim() };
  const navigate = useNavigate();
  const catalogHref = useHref('/teachers/');
  const { user } = useSession();
  const goalsLens = useLiquidLens<HTMLDivElement>('a', { refraction: 'adaptive' });
  const popularLens = useLiquidLens<HTMLElement>('a');
  const subjectsLens = useLiquidLens<HTMLDivElement>('a');
  const pathsLens = useLiquidLens<HTMLElement>('a', { refraction: true });
  useEffect(() => rememberEntry(), []);
  const canRequest = !user || user.role === 'student';
  const enter = (source: 'learn' | 'search') => {
    rememberEntry(source);
    if (canRequest) void api.recordHomepageVisit(source);
  };
  const first = staticTutors().slice(0, 6);
  const tutors = useQuery('home-tutors', () => api.listTutors({ limit: 6 }).then((p) => p.items), first.length ? first : undefined);

  return (
    <PublicLayout>
      <section className="sky-hero" aria-labelledby="hero-title">
        <DesktopLens id="search-optics" target=".sky-search" />
        <h1 id="hero-title">Найдите своего <br/><em>репетитора</em></h1>
        <p className="hero-copy">Сравните цены и свободное время. Напишите преподавателю или запишитесь на урок.</p>
        <search className="hero-search"><form className="sky-search" action={catalogHref} method="get" onSubmit={(event) => {
          event.preventDefault();
          const query = String(new FormData(event.currentTarget).get('query') ?? '').trim();
          enter('search');
          void navigate(query ? '/teachers?' + new URLSearchParams({ query }) : '/teachers');
        }}>
          <Icon name="search" />
          <input ref={searchInput} type="search" name="query" disabled={!ready} value={input} onChange={event => setInput(event.target.value)} maxLength={200} aria-label="Предмет или имя репетитора" placeholder="Предмет, тема или имя репетитора" />
          <button type="button" className="sky-search-clear" aria-label="Очистить поиск" hidden={!input} onClick={() => {setInput('');searchInput.current?.focus({preventScroll:true});}}><Icon name="x" size={18}/></button>
          <Button type="submit" disabled={!ready} size="s" aria-label="Найти репетитора">Найти</Button>
        </form></search>
        <nav {...popularLens.hostProps} className="sky-quick-subjects lg-glide-host" aria-label="Популярные предметы">
          {popularLens.lens}
          {POPULAR_SUBJECTS.map((subject) => (
            <Link key={subject} to={`/teachers?subject=${encodeURIComponent(subject)}`} onClick={() => enter('search')}>{subject}</Link>
          ))}
        </nav>
      </section>
      <section className="sky-hero home-actions" aria-label="Быстрые действия">
        <DesktopLens id="actions-optics" target=".sky-paths" />
        <nav {...pathsLens.hostProps} className="sky-paths lg-glide-host has-paths-lens" aria-label="Помощь с учёбой">
          {pathsLens.lens}
          {canRequest && <Link to="/me/requests/new" state={context}><Icon name="list" /><span>Создать заявку<small>Укажите цель и бюджет</small></span><Icon name="right" /></Link>}
          {canRequest && <Link to="/assistant" state={context}><Icon name="assistant" /><span>Спросить ИИ<small>Разберите задачу по шагам</small></span><Icon name="right" /></Link>}
          {user?.role === 'tutor' && <>
            <Link to="/requests"><Icon name="list" /><span>Заявки учеников<small>Выберите предмет и бюджет</small></span><Icon name="right" /></Link>
            <Link to="/tutor/profile"><Icon name="user" /><span>Моя анкета<small>Предметы, цена и расписание</small></span><Icon name="right" /></Link>
          </>}
          <Link to="/learn" state={context} onClick={() => enter('learn')}><Icon name="book" /><span>Тестирование<small>Проверьте свои знания</small></span><Icon name="right" /></Link>
        </nav>
      </section>

      <section className="sky-show" aria-labelledby="sky-tutors">
        <div className="sec-h">
          <div className="sky-show-heading">
            <h2 className="h2 trh-h2" id="sky-tutors">Репетиторы</h2>
          </div>
          <CatalogArrow onClick={() => enter('search')} />
        </div>
        <TutorShowcase query={tutors} />
      </section>

      <Section title="Выберите цель занятий" className="home-goals">
        <div {...goalsLens.hostProps} className="home-goals-grid lg-glide-host">
          {goalsLens.lens}
          {GOAL_FORMATS.map((item) => (
            <Link key={item.title} to={item.to} className="home-goal-card" onClick={() => enter('search')}>
              <span className="home-goal-ic" aria-hidden="true"><Icon name={item.icon} size={22} /></span>
              <div><h3>{item.title}</h3><p>{item.text}</p></div>
            </Link>
          ))}
        </div>
      </Section>

      <Section title="С чего начать" className="home-ecosystem">
        <div className="home-bento">
          <article className="home-bento-card home-bento-ai">
            <div className="home-bento-copy">
              <span className="home-bento-tag"><Icon name="assistant" size={15} />ИИ-помощник</span>
              <h3>Разберите задачу по шагам</h3>
              <p>Пришлите условие или своё решение. Помощник объяснит ход решения и поможет найти ошибку.</p>
              <Button to="/assistant" variant="line" size="s">Открыть ИИ-помощник</Button>
            </div>
            <div className="home-bento-preview">
              <ChatPreview peer="ИИ-помощник" messages={AI_DEMO_MESSAGES} />
            </div>
          </article>

          <article className="home-bento-card">
            <span className="home-bento-tag"><Icon name="book" size={15} />Тестирование</span>
            <h3>Выберите предмет для теста</h3>
            <p>Ответьте на вопросы и узнайте, какие темы стоит повторить.</p>
            <div {...subjectsLens.hostProps} className="home-bento-pills lg-glide-host">
              {subjectsLens.lens}
              {STUDY_QUICK_LINKS.map((subject) => (
                <Link key={subject} to={`/learn?subject=${encodeURIComponent(subject)}`} onClick={() => enter('learn')}>{subject}</Link>
              ))}
            </div>
            <Button to="/learn" variant="line" size="s" onClick={() => enter('learn')}>Перейти к тестам</Button>
          </article>

          <article className="home-bento-card">
            <span className="home-bento-tag"><Icon name="list" size={15} />Заявка</span>
            <h3>Получите предложения</h3>
            <p>Укажите цель, расписание и бюджет. Сравните отклики и выберите преподавателя.</p>
            <Button to={canRequest ? '/me/requests/new' : '/requests'} state={context} variant="line" size="s">
              {canRequest ? 'Создать заявку' : 'Смотреть заявки'}
            </Button>
          </article>
        </div>
      </Section>

      <section className="home-metrics" aria-label="Платформа в цифрах">
        <StatCard value={11} suffix="+" label="школьных и экзаменационных предметов" icon="school" />
        <StatCard value={0} suffix="%" label="комиссия за уроки — оплата напрямую" icon="wallet" />
        <StatCard value={14} suffix=" дней" label="открытого расписания в анкете" icon="cal" />
        <StatCard value={24} suffix="/7" label="доступ к ИИ-помощнику и тестам" icon="assistant" />
      </section>

      <Section title="Как это работает" className="home-guide">
        <ol className="home-guide-flow">
          {HOW_STEPS.map(({title, text}, index) => (
            <li key={title}>
              <span className="home-guide-num" aria-hidden="true">{index + 1}</span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      <HomePlanPreview />

      <Section title="Вопросы и ответы" className="home-faq">
        <Faq items={STUDENT_FAQ} />
      </Section>

      {!user || (user.role === 'student' && user.canSwitchRole && api.switchRole) ? <Section title="Вы преподаёте?" className="trh-recruit">
        <Button to="/for-repetitor/" variant="line">Стать репетитором</Button>
      </Section> : null}
    </PublicLayout>
  );
}
