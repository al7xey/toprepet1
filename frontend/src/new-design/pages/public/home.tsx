import { useEffect } from 'react';
import { rememberEntry } from '../../lib/contact-entry';
import { Link } from 'react-router-dom';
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
      <section className="trh-hero p-home-hero-recovery" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <h1 id="hero-title" className="hero-h trh-hero-h">
            <span className="p-home-desktop">Найдите своего репетитора</span>
            <span className="p-home-mobile">Разборы задач <span className="p-home-mobile-accent">и репетиторы</span></span>
          </h1>
          <div className="p-home-desktop p-home-recovery-copy">
            <p className="trh-hero-lead">Сравните преподавателей и напишите напрямую. Или оставьте заявку и выберите из откликов.</p>
            <div className="p-home-desktop-actions">
              <Button to="/teachers" size="lg" onClick={() => enter('search')}>Найти репетитора</Button>
              {canRequest && <Button to="/me/requests/new" size="lg" variant="line">Создать заявку</Button>}
            </div>
          </div>
          <div className="p-home-mobile p-home-mobile-copy">
            <p className="trh-hero-lead">Разберитесь в теме бесплатно или найдите преподавателя и напишите ему напрямую.</p>
            <div className="trh-hero-btns p-home-paths">
              <Button to="/learn" size="lg" onClick={() => enter('learn')}>Разобраться с заданием</Button>
              <Button to="/teachers" size="lg" onClick={() => enter('search')}>Найти репетитора</Button>
              {canRequest && <Link className="p-home-request-link" to="/me/requests/new">Создать заявку</Link>}
            </div>
          </div>
        </div>
        <div className="trh-hero-media">
          <img src={publicAssetPath('/images/hero-slide-3-1200.webp')} srcSet={publicAssetSrcSet('/images/hero-slide-3-640.webp 640w, /images/hero-slide-3-1200.webp 1200w')} alt="" sizes="(max-width: 760px) calc(100vw - 32px), (max-width: 1280px) 46vw, 540px" width={640} height={480} fetchPriority="high" />
        </div>
      </section>

      <Section title="Как выбрать репетитора" id="how" className="p-home-steps" reveal={false}>
        <Steps items={HOW_STEPS} revealOnScroll />
      </Section>

      <Section className="p-home-assistant-wrap" reveal={false}>
        <div className="p-home-assistant">
          <div className="as-copy">
            <h2 className="h2 trh-h2">Как решить задачу по шагам</h2>
            {canRequest ? (
              <>
                <p className="cap">Отправьте условие текстом или на фото. Если ИИ узнает предмет, после ответа можно перейти к репетиторам по этому предмету.</p>
                <p className="muted">Помощник доступен после входа. На аккаунт действует лимит запросов.</p>
              </>
            ) : <p className="cap">Бесплатные авторские разборы и короткие тесты по школьным предметам.</p>}
            <div className="p-home-study-actions">
              <Button className="p-home-desktop" to="/learn" size="lg" variant="line" onClick={() => enter('learn')}>Разобраться с заданием</Button>
              {canRequest && <Button to="/assistant" size="lg" variant="line">Открыть Ai-репета</Button>}
            </div>
          </div>
          <figure className="p-home-example">
            <figcaption>Пример разбора</figcaption>
            <strong>15 % от 600. Сколько это?</strong>
            <p>10 % от 600 = 60. Ещё 5 % составят половину от 60, то есть 30.</p>
            <b>Ответ: 60 + 30 = 90</b>
          </figure>
        </div>
      </Section>

      <Section
        title="Репетиторы"
        reveal={false}
        action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}
      >
        <TutorShowcase query={tutors} />
      </Section>

      <Section title="Познакомьтесь до первого занятия" className="trh-intro" reveal={false}>
        <p className="muted">Некоторые репетиторы предлагают бесплатную встречу. Вот что можно обсудить.</p>
        <ol className="g16">
          {([['target', 'Ваша цель', 'Что пока не получается?'], ['cal', 'Формат', 'Как часто удобно заниматься?'], ['route', 'План занятий', 'С какой темы лучше начать?']] as const).map(([icon, title, text]) => (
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
            alt=""
            width={1536}
            height={1024}
            loading="lazy"
          />
          <div className="p-home-trust-copy">
            <h2 className="h2 trh-h2">Проверяем документы репетиторов</h2>
            <p className="muted">Ищите отметку «Документы проверены» в анкете. Она появляется после проверки документов преподавателя.</p>
            <Link to="/help" className="p-home-help">Как связаться с поддержкой</Link>
          </div>
        </div>
      </Section>

      {canRequest && (
        <Section title="Расскажите, какая помощь нужна" className="p-home-request">
        <img
          className="p-home-journey-art"
          src={publicAssetPath('/images/learning-journey.svg')}
          alt=""
          width={1536}
          height={720}
          loading="lazy"
          decoding="async"
        />
          <p>Опишите задачу, укажите бюджет и удобное время. Репетиторы смогут откликнуться, а вы выберете, кому написать.</p>
          <Button to="/me/requests/new" size="lg">Создать заявку</Button>
        </Section>
      )}

      <Section title="Вопросы и ответы" className="home-faq">
        <Faq items={STUDENT_FAQ} />
      </Section>

      <Section title="Вы преподаёте?" className="trh-recruit" reveal>
        <Button to="/for-repetitor/" size="lg" block>Условия для репетиторов</Button>
      </Section>
    </PublicLayout>
  );
}
