import './public-reading.css';
import './landing-refine.css';
import { api, staticTutors } from '../../api';
import { homeFor, useSession } from '../../api/session';
import { useQuery } from '../../api/hooks';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, PageHeader, Panel, Section, Steps } from '../../ui';
import { CatalogArrow, TutorShowcase } from '../../ui/tutor-showcase';
import { TUTOR_FAQ, TUTOR_STEPS } from './content';

export default function TutorsLandingPage() {
  const { user } = useSession();
  const entryHref = user?.role === 'tutor' ? '/tutor/profile' : user ? homeFor(user.role) : '/signup?role=tutor';
  const entryLabel = user?.role === 'tutor' ? 'Моя анкета' : user?.role === 'student' && user.canSwitchRole && api.switchRole ? 'Сменить режим в профиле' : user ? 'Перейти в кабинет' : 'Создать анкету';
  const sampleHref = user?.role === 'tutor' ? '/tutor/materials' : entryHref;
  const sampleLabel = user?.role === 'tutor' ? 'Добавить материал' : entryLabel;
  const canReadRequests = user?.role === 'tutor';
  const first = staticTutors().slice(0, 3);
  const tutors = useQuery('tutors-landing', () => api.listTutors({ limit: 3 }).then((p) => p.items), first.length ? first : undefined);
  return (
    <PublicLayout tight>
      <PageHeader className="p-tutor-landing-heading" title="Разместите анкету репетитора"
        lead="Размещение бесплатно. Ученики платят вам напрямую, без комиссии."
        actions={<Button to={entryHref}>{entryLabel}</Button>} />

      <Section title="Как начать" className="p-tutors-steps"><Steps items={TUTOR_STEPS} layout="cards" revealOnScroll={false} /></Section>

      {canReadRequests && (
        <Panel className="p-tutors-detail">
          <div className="trk-split">
            <div className="trh-sec u-mw560">
              <h2 className="trh-panel-h">Заявки учеников</h2>
              <p className="muted">Смотрите цели, бюджет и расписание бесплатно. Отправлять отклики со своей ценой можно с Pro.</p>
            </div>
            <Button to="/requests" size="lg">Смотреть заявки</Button>
          </div>
        </Panel>
      )}

      <Panel className="p-tutors-detail">
        <div className="trh-sec u-start">
          <h2 className="trh-panel-h u-mw620">Расскажите, как вы преподаёте</h2>
          <p className="muted u-mw560">Добавьте пример задачи и объясните, как вы её разбираете. Так ученику проще выбрать преподавателя.</p>
          <Button to={sampleHref} size="lg">{sampleLabel}</Button>
        </div>
      </Panel>

      <Section className="p-tutors-showcase" reveal title="Анкеты в каталоге" action={<CatalogArrow />}><TutorShowcase query={tutors} /></Section>

      <Section title="Вопросы и ответы" className="p-help-faq"><Faq items={TUTOR_FAQ} /></Section>
    </PublicLayout>
  );
}
