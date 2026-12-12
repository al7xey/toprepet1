import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, PageHeader, Section } from '../../ui';
import { STUDENT_FAQ } from './content';

const MORE_FAQ: [string, string][] = [
  ['Когда списываются деньги?', 'TopRepet не списывает оплату занятий. Согласуйте способ и срок оплаты напрямую с репетитором.'],
  ['Когда нужно дождаться подтверждения?', 'Свободное время из анкеты подтверждается сразу. Если вы записались по отклику на заявку, дождитесь ответа репетитора. Если он не ответит вовремя, такая запись отменится.'],
  ['Как перенести урок?', 'Откройте урок в разделе «Мои уроки», нажмите «Перенести» и выберите другое время. Репетитор подтвердит перенос.'],
];
const FAQ = [...STUDENT_FAQ, ...MORE_FAQ];
// Опубликованный контакт TopRepet; без заготовленного текста записи или отправки.
const SUPPORT_TELEGRAM = 'https://t.me/toprepet_manager';
const FAQ_SCHEMA = {
  '@context': 'https://schema.org', '@type': 'FAQPage', '@id': 'https://toprepet.ru/help/#faq',
  mainEntity: FAQ.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })),
};

/** Помощь: ответы на частые вопросы про запись, оплату, отмену и переносы. */
export default function HelpPage() {
  return (
    <PublicLayout tight>
      <PageHeader title="Помощь" />
      <script type="application/ld+json">{JSON.stringify(FAQ_SCHEMA).replace(/</g, '\\u003c')}</script>
      <Section title="Связаться с поддержкой" reveal={false}>
        <p>Если возникла проблема с уроком, откройте его и нажмите «Сообщить о проблеме». По другим вопросам можно написать в Telegram.</p>
        <div className="trk-actions">
          <Button to="/me/lessons" variant="line">Открыть мои уроки</Button>
          <Button href={SUPPORT_TELEGRAM} variant="line">Написать в Telegram</Button>
        </div>
      </Section>
      <Section title="Вопросы и ответы"><Faq items={FAQ} /></Section>
    </PublicLayout>
  );
}
