import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import './public-reading.css';
import './landing-refine.css';
import './help-refine.css';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, PageHeader, Section, Tabs, SearchField, Icon, EmptyState } from '../../ui';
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
  const admin = user?.role === 'admin';
  const tutor = user ? user.role === 'tutor' : params.get('role') === 'tutor';
  const items: [string,string][] = admin ? [['Где проверять спорные занятия?', 'Откройте раздел «Споры». Там доступны открытые и рассмотренные обращения.'], ['Где проверять жалобы на чаты?', 'В разделе «Споры» откройте «Жалобы на чаты». Используйте номер обращения.'], ['Где проверять анкеты и документы?', 'Используйте разделы «Анкеты репетиторов» и «Проверка документов» в кабинете администратора.']] : tutor ? TUTOR_FAQ : FAQ;
  const [query, setQuery] = useState('');
  const normalize = (text: string) => text.toLocaleLowerCase('ru').replace(/ё/g, 'е');
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean).map(word=>word.length>4?word.replace(/[аеёиоуыэюя]$/,''):word);
  const visible = items.filter(([question, answer]) => words.every(word => normalize(question + ' ' + answer).includes(word)));
  const faqRef=useRef<HTMLDivElement>(null);
  const contactRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    // Search also matches answers. Reveal the sole result once so it is readable.
    if(words.length&&visible.length===1){const answer=faqRef.current?.querySelector('details');if(answer)answer.open=true;}
  },[query,tutor,visible.length,words.length]);
  const setAudience = (role: 'student' | 'tutor') => {
    const next = new URLSearchParams(params);
    if (role === 'tutor') next.set('role', role); else next.delete('role');
    setParams(next, { replace: true, preventScrollReset: true });
  };
  return (
    <PublicLayout tight>
      <PageHeader title="Помощь" lead="Найдите ответ или свяжитесь с поддержкой." />
      <script type="application/ld+json">{JSON.stringify(faqSchema(items)).replace(/</g, '\\u003c')}</script>
      {!user && <Tabs value={tutor ? 'tutor' : 'student'} onChange={setAudience} items={[{value:'student',label:'Ученику'},{value:'tutor',label:'Репетитору'}]} />}
      <div className="p-help-index">
        <SearchField label="Поиск по вопросам" placeholder="Например, оплата" value={query} onChange={setQuery}/>
        <button type="button" className="p-help-jump" onClick={()=>{const contact=contactRef.current;if(!contact)return;contact.focus({preventScroll:true});contact.scrollIntoView({block:"start",behavior:"instant"});}}><Icon name="chat" />Связаться с поддержкой<Icon name="right" /></button>
      </div>
      <Section title="Вопросы и ответы" className="p-help-faq" reveal={false}>
        {query.trim()&&<div className="p-reading-results"><output>Найдено ответов: {visible.length} из {items.length}</output></div>}
        {visible.length ? <div ref={faqRef}><Faq items={visible} /></div> : <EmptyState icon="search" title="Ответ не найден" text="Попробуйте другие слова или напишите в поддержку." actions={<Button variant="line" onClick={()=>setQuery('')}>Все вопросы</Button>}/>}
      </Section>
      <Section id="help-contact" ref={contactRef} tabIndex={-1} title="Связаться с поддержкой" className="p-help-contact" reveal={false}>
        <div className="p-help-ways">
          <div>
            <h3 className="h3"><Icon name="cal" />{admin?'Споры и жалобы':'Вопрос по занятию'}</h3>
            <p>{admin?'Откройте очередь обращений, чтобы проверить спор или найти жалобу по номеру.':tutor ? 'Откройте нужный урок, чтобы проверить запись и связаться с учеником.' : 'Откройте нужный урок и нажмите «Сообщить о проблеме».'}</p>
            <Button to={admin?'/admin/disputes':tutor ? '/tutor/lessons' : '/me/lessons'} variant="line">{admin?'Открыть споры':'Открыть мои уроки'}</Button>
          </div>
          <div>
            <h3 className="h3"><Icon name="chat" />Другой вопрос</h3>
            <p>Опишите, что произошло. Не присылайте пароль и данные карты.</p>
            <Button href={SUPPORT_TELEGRAM} variant="line">Написать в Telegram</Button>
          </div>
        </div>
      </Section>
    </PublicLayout>
  );
}
