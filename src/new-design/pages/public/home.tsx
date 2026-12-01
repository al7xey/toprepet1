import { useMemo, type CSSProperties } from 'react';
import { api, staticTutors } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import { Button, CarouselDots, ChatPreview, FanCards, Faq, Icon, IconButton, Magnetic, Marker, Marquee, NotificationStack, Section, StatCard, Steps, Ticks, WordRoll } from '../../ui';
import { TutorShowcase } from '../../ui/tutor-showcase';
import { HOW_STEPS, STUDENT_FAQ } from './content';
import { publicAssetPath, publicAssetSrcSet } from '../../../shared/lib/public-assets';
import './home-visual.css';

const ROLL = ['математике', 'английскому', 'химии', 'физике', 'русскому', 'информатике', 'истории'];
const PERKS = [
  { icon: 'shield', text: 'Документы репетиторов проверены' },
  { icon: 'gift', text: 'Бесплатное знакомство' },
  { icon: 'wallet', text: 'Оплата после подтверждения' },
  { icon: 'repeat', text: 'Перенос без штрафа за 4 часа' },
  { icon: 'chat', text: 'Чат с репетитором до записи' },
  { icon: 'video', text: 'Уроки онлайн из любого города' },
  { icon: 'cal', text: 'Свободное время видно сразу' },
];

export default function HomePage() {
  const { user } = useSession();
  const first = staticTutors().slice(0, 6);
  const tutors = useQuery('home-tutors', () => api.listTutors({ limit: 6 }).then((p) => p.items), first);
  const all = useQuery('home-stats', () => api.listTutors({ limit: 100 }), { items: staticTutors(), total: staticTutors().length, nextCursor: null });
  const stats = useMemo(() => {
    const items = all.data?.items ?? [];
    return {
      total: all.data?.total ?? items.length,
      subjects: new Set(items.flatMap((t) => t.subjects)).size,
      minPrice: items.length ? Math.min(...items.map((t) => t.studentPrice)) : 0,
      intro: items.filter((t) => t.introMinutes > 0).length,
    };
  }, [all.data]);
  const people = (tutors.data ?? first).slice(0, 4);
  const lead = people[0];
  const student = !user || user.role === 'student';

  return (
    <PublicLayout>
      <section className="trh-hero hm-hero" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <span className="hm-eyebrow"><span className="hm-live mo-pulse" aria-hidden="true" />Онлайн-занятия один на один · школа, ОГЭ, ЕГЭ</span>
          <h1 id="hero-title" className="hero-h trh-hero-h">
            <span className="trh-ln"><span>Топ репет —</span></span>
            <span className="trh-ln trh-ln2"><Marker><span className="trh-shine">топ результат</span></Marker></span>
          </h1>
          <p className="hm-roll">Занятия по <WordRoll words={ROLL} /></p>
          <p className="trh-hero-lead">Выберите репетитора, посмотрите свободное время и познакомьтесь бесплатно. Оплата — только после подтверждения урока.</p>
          <div className="trh-hero-btns hm-btns">
            <Magnetic><Button to="/teachers" size="lg" className="trh-cta" iconAfter="right">Найти репетитора</Button></Magnetic>
            {student && <Magnetic><Button to="/me/requests/new" variant="warm" size="lg">Создать заявку</Button></Magnetic>}
          </div>
          <div className="hm-proof">
            <span className="hm-faces" aria-hidden="true">{people.map((t) => <img key={t.id} src={t.photo} alt="" loading="lazy" />)}</span>
            <span><b>{stats.total} {stats.total % 10 === 1 && stats.total % 100 !== 11 ? 'репетитор' : 'репетиторов'}</b> с проверенными документами</span>
          </div>
        </div>
        <div className="trh-hero-media hm-hero-media">
          <div className="hm-hero-art">
            <img src={publicAssetPath('/images/hero-slide-3-1200.webp')} srcSet={publicAssetSrcSet('/images/hero-slide-3-640.webp 640w, /images/hero-slide-3-1200.webp 1200w')} sizes="(min-width:1440px) 640px, (min-width:761px) 46vw, calc(100vw - 32px)" alt="Ученица занимается за ноутбуком" width={1200} height={900} fetchPriority="high" />
          </div>
          <span className="hm-chip lg-glass mo-float" aria-hidden="true"><Icon name="gift" />Знакомство бесплатно</span>
          {lead && <span className="hm-chip hm-chip-b lg-glass mo-float d2" aria-hidden="true"><img src={lead.photo} alt="" />{lead.name} · {rub(lead.studentPrice)}</span>}
          <NotificationStack className="hm-stack" items={[
            { icon: 'circle-check', title: 'Урок подтверждён', text: 'Математика · завтра в 18:00', tone: 'ok' },
            { icon: 'chat', title: 'Новое сообщение', text: `${lead?.name ?? 'Репетитор'}: «Пришлите задание»` },
            { icon: 'gift', title: 'Бесплатное знакомство', text: 'Есть свободное время сегодня' },
            { icon: 'wallet', title: 'Оплата заморожена', text: 'Спишется после урока' },
          ]} />
        </div>
      </section>

      <Marquee items={PERKS} label="Почему TopRepet" />

      <section className="hm-stats" aria-label="TopRepet в цифрах" data-reveal>
        <StatCard icon="school" value={stats.total} label="репетиторов в каталоге" />
        <StatCard icon="book" value={stats.subjects} label="предметов: школа и экзамены" />
        <StatCard icon="wallet" value={stats.minPrice} prefix="от " format={(n) => rub(n)} label="за урок, цена без доплат" />
        <StatCard icon="gift" value={stats.intro} label="проводят знакомство бесплатно" />
      </section>

      <Section title="Как всё устроено" id="how" className="hm-how" lead="Четыре шага от поиска до первого урока. Записаться можно за пару минут.">
        <Steps items={HOW_STEPS} layout="cards" icons={['target', 'search', 'gift', 'cal']} revealOnScroll />
      </Section>

      <Section title="Топ репеты" reveal={false} className="hm-tutors" action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}>
        <TutorShowcase query={tutors} />
        <CarouselDots selector=".trh-teachers" count={tutors.data?.length ?? 6} />
      </Section>

      <Section title="Познакомьтесь до первого занятия" className="trh-intro hm-intro">
        <p className="cap">На знакомстве репетитор узнаёт вашу цель и предлагает план. Это бесплатно и ни к чему не обязывает.</p>
        <ol className="g16">
          {([['target', 'Определим цель', 'Разберёмся, с чем нужна помощь.'], ['cal', 'Согласуем формат', 'Обсудим график и удобный темп.'], ['route', 'Составим план', 'Определим, с чего начать занятия.']] as const).map(([icon, title, text], i) => (
            <li key={title} className="fr p-home-intro-step" data-reveal style={{ '--d': i } as CSSProperties}>
              <span className="ic-sq"><Icon name={icon} /></span>
              <div className="g4"><b className="u-fs18">{title}</b><span className="muted">{text}</span></div>
            </li>
          ))}
        </ol>
        <div className="hm-cta-row"><Magnetic><Button to="/teachers?intro=1" size="lg">Бесплатное знакомство</Button></Magnetic></div>
        <div className="hm-intro-chat" data-reveal>
          <ChatPreview peer={lead?.name ?? 'Анастасия'} photo={lead?.photo} messages={[
            { text: 'Здравствуйте! Нужно подтянуть алгебру к контрольной.', time: '18:02', mine: true },
            { text: 'Здравствуйте! Давайте начнём с бесплатного знакомства: разберём темы и составим план.', time: '18:03' },
            { text: 'Отлично, завтра в 18:00 удобно?', time: '18:04', mine: true },
            { text: 'Да, записала вас. До встречи!', time: '18:05' },
          ]} />
        </div>
      </Section>

      <Section className="p-home-trust hm-trust" reveal>
        <div className="p-home-trust-panel">
          <img className="p-home-trust-art" src={publicAssetPath('/images/payment-trust.webp')} alt="Ученик спокойно читает книгу рядом с большим замком — символ безопасной оплаты" width={1536} height={1024} loading="lazy" />
          <div className="p-home-trust-copy">
            <span className="hm-kicker"><Icon name="lock" />Безопасная оплата</span>
            <h2 className="h2 trh-h2">100% гарантия возврата средств</h2>
            <p className="cap">Если оплаченное занятие не состоялось, вернём деньги полностью.</p>
            <Ticks items={[
              'Деньги замораживаются при записи и не уходят репетитору сразу',
              'Выплата репетитору — только после проведённого занятия',
              'Поддержка разберётся в спорной ситуации и оформит возврат',
            ]} />
          </div>
        </div>
      </Section>

      <Section className="trh-recruit hm-recruit" reveal>
        <div className="hm-recruit-copy">
          <span className="hm-kicker"><Icon name="school" />Для преподавателей</span>
          <h2 className="h2 trh-h2">Вы репетитор? Найдём для вас учеников</h2>
          <p className="cap">Создайте анкету, укажите цену и свободное время. Ученики запишутся сами, а заявки придут в кабинет.</p>
          <Ticks items={['Сами назначаете цену и расписание', 'Заявки учеников с откликом в один шаг', 'Выплаты после каждого урока']} />
          <div className="hm-cta-row"><Magnetic><Button to="/for-repetitor/" size="lg">Стать топ-репетом</Button></Magnetic></div>
        </div>
        <FanCards cards={(tutors.data ?? first).slice(0, 3).map((t) => ({ photo: t.photo, name: t.name, sub: t.cardSubjects }))} />
      </Section>

      <Section title="Вопросы и ответы" className="hm-faq">
        <aside className="hm-faq-aside">
          <p className="cap">Не нашли ответ? Загляните в раздел помощи или напишите репетитору прямо из анкеты.</p>
          <Button to="/help" variant="line" icon="help">Помощь</Button>
        </aside>
        <Faq items={STUDENT_FAQ} />
      </Section>
    </PublicLayout>
  );
}
