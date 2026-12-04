import { api, staticTutors } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, Icon, IconButton, Section, Steps } from '../../ui';
import { TutorShowcase } from '../../ui/tutor-showcase';
import { HOW_STEPS, STUDENT_FAQ } from './content';
import { publicAssetPath, publicAssetSrcSet } from '../../../shared/lib/public-assets';
import './home-visual.css';


export default function HomePage() {
  const { user } = useSession();
  const canRequest = !user || user.role === 'student';
  const first = staticTutors().slice(0, 6);
  const tutors = useQuery('home-tutors', () => api.listTutors({ limit: 6 }).then((p) => p.items), first);

  return (
    <PublicLayout>
      <section className="trh-hero" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <h1 id="hero-title" className="hero-h trh-hero-h">
            <span className="trh-ln"><span>Топ репет —</span></span>
            <span className="trh-ln trh-ln2"><span className="trh-shine">топ результат</span></span>
          </h1>
          <p className="trh-hero-lead">Расскажите о своей задаче и получите предложения от репетиторов. Или выберите преподавателя в каталоге и запишитесь сами.</p>
          <div className="trh-hero-btns">
            {canRequest && <Button to="/me/requests/new" size="lg" className="trh-cta">Создать заявку</Button>}
            <Button to="/teachers" variant={canRequest ? "line" : "primary"} size="lg">Найти репетитора</Button>
          </div>
          <ul className="trh-dk-only trh-hero-trust" aria-label="Почему TopRepet">
            <li><Icon name="shield" size={18} />Документы проверены</li>
            <li><Icon name="gift" size={18} />Знакомство бесплатно</li>
            <li><Icon name="card" size={18} />Возврат, если урок не состоялся</li>
          </ul>
        </div>
        <div className="trh-hero-media">
          <img src={publicAssetPath('/images/hero-slide-3-1200.webp')} srcSet={publicAssetSrcSet('/images/hero-slide-3-640.webp 640w, /images/hero-slide-3-1200.webp 1200w')} sizes="(min-width:1440px) 640px, (min-width:761px) 46vw, calc(100vw - 32px)" alt="Ученица занимается за ноутбуком" width={1200} height={900} fetchPriority="high" />
        </div>
      </section>

      <Section title="Как всё устроено" id="how" className="p-home-steps" reveal={false}>
        <Steps items={HOW_STEPS} revealOnScroll />
      </Section>

      <Section
        title="Топ репеты"
        reveal={false}
        action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}
      >
        <TutorShowcase query={tutors} />
      </Section>

      <Section title="Познакомьтесь до первого занятия" className="trh-intro" reveal={false}>
        <p className="trh-dk-only trh-intro-lead">20 минут по видеосвязи, бесплатно. Поймёте, подходит ли вам репетитор, ещё до оплаты.</p>
        <img className="trh-dk-only trh-intro-art" src={publicAssetPath('/images/intro-call.svg')} alt="" width={560} height={440} loading="lazy" decoding="async" />
        <ol className="g16 trh-intro-road">
          {([['target', 'Определим цель', 'Разберёмся, с чем нужна помощь.'], ['cal', 'Согласуем формат', 'Обсудим график и удобный темп.'], ['route', 'Составим план', 'Определим, с чего начать занятия.']] as const).map(([icon, title, text]) => (
            <li key={title} className="fr p-home-intro-step">
              <span className="ic-sq"><Icon name={icon} /></span>
              <div className="g4"><b className="u-fs18">{title}</b><span className="muted">{text}</span></div>
            </li>
          ))}
        </ol>
        <Button to="/teachers?intro=1" size="lg" block>Бесплатное знакомство</Button>
      </Section>

      <Section className="p-home-trust" reveal>
        <div className="p-home-trust-panel">
          <img
            className="p-home-trust-art"
            src={publicAssetPath('/images/payment-trust.webp')}
            alt="Ученик спокойно читает книгу рядом с большим замком — символ безопасной оплаты"
            width={1536}
            height={1024}
            loading="lazy"
          />
          <div className="p-home-trust-copy">
            <h2 className="h2 trh-h2">100% гарантия возврата средств</h2>
            <p className="cap">Если оплаченное занятие не состоялось, вернём деньги полностью.</p>
            <p className="muted">TopRepet выступает посредником между вами и репетитором: деньги не перечисляются преподавателю сразу, а выплачиваются только после проведённого занятия. В других спорных ситуациях поддержка поможет разобраться и при наличии оснований оформить возврат.</p>
          </div>
        </div>
      </Section>

      {canRequest && (
        <Section title="Расскажите, какая помощь нужна" className="p-home-request">
          <p>Подходящие репетиторы откликнутся на вашу заявку и предложат время и стоимость занятий.</p>
          <ul className="trh-dk-only trh-request-points">
            <li><Icon name="check" size={18} />Заявка бесплатная и занимает пару минут</li>
            <li><Icon name="check" size={18} />Отклики приходят в чат с ценой и временем</li>
            <li><Icon name="check" size={18} />Выбираете сами, без обязательств</li>
          </ul>
          <Button to="/me/requests/new" size="lg">Создать заявку</Button>
          <img className="trh-dk-only trh-request-art" src={publicAssetPath('/images/request-offers.svg')} alt="" width={520} height={400} loading="lazy" decoding="async" />
        </Section>
      )}

      <Section title="Вопросы и ответы">
        <Faq items={STUDENT_FAQ} />
      </Section>

      <Section title="Вы репетитор? Найдём для вас учеников" className="trh-recruit" reveal>
        <img className="trh-dk-only trh-recruit-art" src={publicAssetPath('/images/recruit-tutor.svg')} alt="" width={360} height={260} loading="lazy" decoding="async" />
        <p className="trh-dk-only trh-recruit-lead">Заявки учеников по вашим предметам, удобное расписание и выплаты после каждого занятия.</p>
        <Button to="/for-repetitor/" size="lg" block>Стать топ-репетом</Button>
      </Section>
    </PublicLayout>
  );
}
