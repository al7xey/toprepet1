import { DesktopLens, movingLens } from '../../ui/desktop-lens';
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

export default function HomePage() {
  const [input, setInput] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const ready = useSyncExternalStore(noSubscription, () => true, () => false);
  const context = { homeQuery: input.trim() };
  const navigate = useNavigate();
  const catalogHref = useHref('/teachers/');
  const { user } = useSession();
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
        <search className="hero-search"><form className="sky-search" action={catalogHref} method="get" onSubmit={(event) => {
          event.preventDefault();
          const query = String(new FormData(event.currentTarget).get('query') ?? '').trim();
          enter('search');
          void navigate(query ? '/teachers?' + new URLSearchParams({ query }) : '/teachers');
        }}>
          <Icon name="search" />
          <input ref={searchInput} type="search" name="query" disabled={!ready} value={input} onChange={event => setInput(event.target.value)} maxLength={200} aria-label="Предмет или имя репетитора" placeholder="Предмет или имя" />
          <button type="button" className="sky-search-clear" aria-label="Очистить поиск" hidden={!input} onClick={() => {setInput('');searchInput.current?.focus({preventScroll:true});}}><Icon name="x" size={18}/></button>
          <Button type="submit" disabled={!ready} size="s" aria-label="Найти репетитора">Найти</Button>
        </form></search>
      </section>
      <section className="sky-hero home-actions-sticky" aria-label="Быстрые действия">
        <DesktopLens id="actions-optics" target=".sky-paths" />
        <nav {...movingLens} className="sky-paths" aria-label="Помощь с учёбой">
          {canRequest && <Link to="/me/requests/new" state={context}><Icon name="list" /><span>Создать заявку<small>Укажите цель и бюджет</small></span><Icon name="right" /></Link>}
          {canRequest && <Link to="/assistant" state={context}><Icon name="chat-round" /><span>Спросить ИИ<small>Разберите задачу по шагам</small></span><Icon name="right" /></Link>}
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
            <p>Сравните предметы, цены и отзывы.</p>
          </div>
          <CatalogArrow onClick={() => enter('search')} />
        </div>
        <TutorShowcase query={tutors} />
      </section>

      <Section title="Как это работает" className="home-guide">
        <ol className="home-guide-flow">
          {HOW_STEPS.map(({title, text}) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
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
