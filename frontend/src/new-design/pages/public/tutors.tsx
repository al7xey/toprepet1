import './home-visual.css';
import { api, staticTutors } from '../../api';
import { homeFor, useSession } from '../../api/session';
import { useQuery } from '../../api/hooks';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, IconButton, Panel, Section, Steps } from '../../ui';
import { TutorShowcase } from '../../ui/tutor-showcase';
import { TUTOR_FAQ, TUTOR_STEPS } from './content';

export default function TutorsLandingPage() {
  const { user } = useSession();
  const entryHref = user ? homeFor(user.role) : '/signup?role=tutor';
  const entryLabel = user?.role === 'tutor' ? 'Мой кабинет' : user ? 'Перейти в кабинет' : 'Создать анкету';
  const canReadRequests = user?.role === 'tutor';
  const first = staticTutors().slice(0, 6);
  const tutors = useQuery('tutors-landing', () => api.listTutors({ limit: 6 }).then((p) => p.items), first.length ? first : undefined);
  return (
    <PublicLayout>
      <section className="trh-hero" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <h1 id="hero-title" className="hero-h trh-hero-h">
            Разместите анкету <span>репетитора</span>
          </h1>
          <p className="trh-hero-lead">Размещение бесплатно. Назначайте цену сами и получайте оплату от ученика напрямую, без комиссии.</p>
          <div className="trh-hero-btns">
            <Button to={entryHref} size="lg" className="trh-cta">{entryLabel}</Button>
          </div>
        </div>
      </section>

      <Section title="Как начать" reveal><Steps items={TUTOR_STEPS} revealOnScroll /></Section>

      {canReadRequests && (
        <Panel>
          <div className="trk-split">
            <div className="trh-sec u-mw560">
              <h2 className="trh-panel-h">Заявки учеников</h2>
              <p className="muted">Сравните цели, бюджет и расписание учеников. Откликайтесь, если можете помочь.</p>
            </div>
            <Button to="/requests" size="lg">Смотреть заявки</Button>
          </div>
        </Panel>
      )}

      <Section reveal title="Анкеты в каталоге" action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}><TutorShowcase query={tutors} /></Section>

      <Panel>
        <div className="trh-sec u-start">
          <h2 className="trh-panel-h u-mw620">Расскажите, как вы преподаёте</h2>
          <p className="muted u-mw560">Добавьте пример задачи и объясните, как вы её разбираете. Так ученику проще выбрать преподавателя.</p>
          <Button to={entryHref} size="lg">{entryLabel}</Button>
        </div>
      </Panel>

      <Section title="Вопросы и ответы" reveal><Faq items={TUTOR_FAQ} /></Section>
    </PublicLayout>
  );
}
