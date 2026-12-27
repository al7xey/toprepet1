import { useSearchParams } from 'react-router-dom';
import './public-reading.css';
import './landing-refine.css';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, PageHeader, Section, Tabs } from '../../ui';
import { STUDENT_FAQ, TUTOR_FAQ } from './content';

const MORE_FAQ: [string, string][] = [
  ['Кому платить за урок?', 'Согласуйте оплату и её сроки с репетитором. TopRepet не принимает оплату за урок и не списывает деньги с карты.'],
  ['Когда нужно дождаться подтверждения?', 'Свободное время из анкеты подтверждается сразу. Если вы записались по отклику на заявку, дождитесь ответа репетитора. Если он не ответит вовремя, такая запись отменится.'],
];
const FAQ = [...STUDENT_FAQ, ...MORE_FAQ];
// Опубликованный контакт TopRepet; без заготовленного текста записи или отправки.
const SUPPORT_TELEGRAM = 'https://t.me/toprepet_manager';
const faqSchema = (items: [string, string][]) => ({
  '@context': 'https://schema.org', '@type': 'FAQPage', '@id': 'https://toprepet.ru/help/#faq',
  mainEntity: items.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })),
});

/** Помощь: ответы на частые вопросы про запись, оплату, отмену и переносы. */
export default function HelpPage() {
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const tutor = user ? user.role === 'tutor' : params.get('role') === 'tutor';
  const items = tutor ? TUTOR_FAQ : FAQ;
  const setAudience = (role: 'student' | 'tutor') => {
    const next = new URLSearchParams(params);
    if (role === 'tutor') next.set('role', role); else next.delete('role');
    setParams(next, { replace: true, preventScrollReset: true });
  };
  return (
    <PublicLayout tight>
      <PageHeader title="Помощь" />
      <script type="application/ld+json">{JSON.stringify(faqSchema(items)).replace(/</g, '\\u003c')}</script>
      {!user && <Tabs value={tutor ? 'tutor' : 'student'} onChange={setAudience} items={[{value:'student',label:'Ученику'},{value:'tutor',label:'Репетитору'}]} />}
      <Section title="Связаться с поддержкой" className="p-help-contact" reveal={false}>
        <div className="p-help-ways">
          <div>
            <h3 className="h3">Вопрос по занятию</h3>
            <p>{tutor ? 'Откройте нужный урок, чтобы проверить запись и связаться с учеником.' : 'Откройте нужный урок и нажмите «Сообщить о проблеме».'}</p>
            <Button to={tutor ? '/tutor/lessons' : '/me/lessons'} variant="line">Открыть мои уроки</Button>
          </div>
          <div>
            <h3 className="h3">Другой вопрос</h3>
            <p>Опишите, что произошло. Не присылайте пароль и данные карты.</p>
            <Button href={SUPPORT_TELEGRAM} variant="line">Написать в Telegram</Button>
          </div>
        </div>
      </Section>
      <Section title="Вопросы и ответы" className="p-help-faq">
        <Faq items={items} />
      </Section>
    </PublicLayout>
  );
}
