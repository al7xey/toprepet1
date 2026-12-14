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
      <section className="trh-hero p-home-hero" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <h1 id="hero-title" className="hero-h trh-hero-h">
            Разборы задач <span>и репетиторы</span>
          </h1>
          <p className="trh-hero-lead">
            {canRequest ? 'Выберите преподавателя сами или соберите отклики на заявку.' : 'Смотрите анкеты преподавателей и бесплатные разборы задач.'}
          </p>
          <div className="trh-hero-btns p-home-actions">
            <div className="p-home-paths">
              <Button to="/teachers" size="lg" onClick={() => enter('search')}>Найти репетитора</Button>
              {canRequest && <Button to="/me/requests/new" size="lg" variant="line">Создать заявку</Button>}
            </div>
            <Link to="/learn" className="p-home-learn" onClick={() => enter('learn')}>Разобраться с заданием</Link>
          </div>
        </div>
        <div className="trh-hero-media">
          <img src={publicAssetPath('/images/hero-slide-3-1200.webp')} srcSet={publicAssetSrcSet('/images/hero-slide-3-640.webp 640w, /images/hero-slide-3-1200.webp 1200w')} alt="" sizes="(max-width: 760px) calc(100vw - 32px), (max-width: 1280px) 46vw, 540px" width={640} height={480} fetchPriority="high" />
        </div>
      </section>

      <Section title="Как выбрать репетитора" id="how" className="p-home-steps" reveal={false}>
        <div className="p-home-guide">
          <Steps items={HOW_STEPS} revealOnScroll />
          <img
            src={publicAssetPath('/images/home-tutor-call.webp')}
            alt=""
            width={660}
            height={440}
            loading="lazy"
            decoding="async"
          />
        </div>
      </Section>

      <Section
        title="Репетиторы"
        className="p-home-tutors"
        reveal={false}
        action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}
      >
        <TutorShowcase query={tutors} />
      </Section>

      {canRequest && (
        <Section className="p-home-assistant-wrap" reveal={false}>
          <div className="p-home-assistant">
            <div className="as-copy">
              <h2 className="h2 trh-h2">Как решить задачу по шагам</h2>
              <p>Пришлите условие текстом или на фото.</p>
              <p className="muted">Нужен вход. Есть лимит запросов.</p>
              <Button to="/assistant" size="lg" variant="line">Открыть Ai-репета</Button>
            </div>
            <figure className="p-home-example">
              <figcaption>Как найти 15 % от 600?</figcaption>
              <span className="sr-only">10 % от 600 — это 60. Ещё 5 % — половина от 60, то есть 30. Складываем: 60 плюс 30 равно 90.</span>
              <div className="p-home-sum" aria-hidden="true">
                <span>10 %<b>60</b></span>
                <span>+</span>
                <span>5 %<b>30</b></span>
                <span>=</span>
                <span>15 %<b>90</b></span>
              </div>
            </figure>
          </div>
        </Section>
      )}

      <Section title="Познакомьтесь до первого занятия" className="trh-intro" reveal={false}>
        <p className="muted">Некоторые репетиторы предлагают бесплатную встречу.</p>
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
            <p className="muted">Ищите отметку «Документы проверены» в анкете.</p>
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
          <p>Укажите цель, бюджет и время. Из откликов выберите, кому написать.</p>
          <Button to="/me/requests/new" size="lg" variant="line">Создать заявку</Button>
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
