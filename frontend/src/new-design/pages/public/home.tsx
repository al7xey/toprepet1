import { DesktopLens, movingLens } from '../../ui/desktop-lens';
import { useEffect } from 'react';
import { rememberEntry } from '../../lib/contact-entry';
import { Link, useNavigate } from 'react-router-dom';
import { api, staticTutors } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, Icon, Section } from '../../ui';
import { TutorShowcase } from '../../ui/tutor-showcase';
import { HOW_STEPS, STUDENT_FAQ } from './content';
import './sky-home.css';


export default function HomePage() {
  const navigate = useNavigate();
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
        <svg className="sky-flight" viewBox="0 0 260 155" fill="none" aria-hidden="true">
          <path d="M2 142C143 169 143 52 88 81S122 166 185 60" stroke="white" strokeWidth="2" strokeDasharray="5 7" strokeLinecap="round"/>
          <g>
            <path fill="#ffffff" d="M142 39 252 5l-40 83-24-26-18 12 4-23z"/>
            <path fill="#74aef3" d="m174 51 78-46-69 51-13 18z"/>
            <path fill="#2667c9" d="m170 74 13-18 9 9z"/>
            <path fill="#e1f3ff" d="M183 56 252 5l-40 83z"/>
          </g>
        </svg>
        <h1 id="hero-title">Найдите своего <br/><em>репетитора</em></h1>
        <p className="hero-copy">Сравните цены и расписание. Напишите преподавателю напрямую или оставьте заявку.</p>
        <search className="hero-search"><form className="sky-search" onSubmit={(event) => {
          event.preventDefault();
          const query = String(new FormData(event.currentTarget).get('query') ?? '').trim();
          enter('search');
          void navigate(query ? '/teachers?' + new URLSearchParams({ query }) : '/teachers');
        }}>
          <Icon name="search" />
          <input type="search" name="query" maxLength={200} aria-label="Предмет или имя репетитора" placeholder="Предмет или имя" />
          <Button type="submit" size="s" aria-label="Найти репетитора">Найти</Button>
        </form></search>
        <div {...movingLens} className="sky-topics">
          {['Математика', 'Английский язык', 'Физика', 'Русский язык'].map(subject =>
            <Link key={subject} to={'/teachers?' + new URLSearchParams({subject})} onClick={() => enter('search')}>{subject}</Link>)}
        </div>
        <DesktopLens id="actions-optics" target=".sky-paths" />
        <nav {...movingLens} className="sky-paths" aria-label="Помощь с учёбой">
          {canRequest && <Link to="/me/requests/new"><Icon name="list" /><span>Создать заявку<small>Укажите цель и бюджет</small></span><Icon name="right" /></Link>}
          {canRequest && <Link to="/assistant"><Icon name="chat-round" /><span>ИИ-помощник<small>Разберите задачу по шагам</small></span><Icon name="right" /></Link>}
          <Link to="/learn" onClick={() => enter('learn')}><Icon name="book" /><span>Разборы заданий<small>Изучите готовые решения</small></span><Icon name="right" /></Link>
        </nav>
      </section>

      <section className="sky-show" aria-labelledby="sky-tutors">
        <div className="sec-h">
          <h2 className="h2 trh-h2" id="sky-tutors">Репетиторы</h2>
          <Link className="sky-show-next" to="/teachers" aria-label="Все анкеты" onClick={() => enter('search')}>
            <span>Все анкеты</span><Icon name="arrow" />
          </Link>
        </div>
        <TutorShowcase query={tutors} />
      </section>

      <Section title="Как это работает" className="home-guide">
        <ol>
          {HOW_STEPS.map(({title, text}, index) => (
            <li key={title}>
              <span aria-hidden="true">{index + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Вопросы и ответы" className="home-faq">
        <Faq items={STUDENT_FAQ} />
      </Section>

      <Section title="Вы преподаёте?" className="trh-recruit">
        <Button to="/for-repetitor/" size="lg" block>Стать репетитором</Button>
      </Section>
    </PublicLayout>
  );
}
