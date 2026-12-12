import { useEffect } from 'react';
import { rememberEntry } from '../../lib/contact-entry';
import { Link } from 'react-router-dom';
import { api, staticTutors } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, Icon, IconButton, Section, Steps } from '../../ui';
import { AiArt } from './ai-art';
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
      <section className="trh-hero" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <h1 id="hero-title" className="hero-h trh-hero-h">
            <span className="trh-ln"><span>Топ репет —</span></span>
            <span className="trh-ln trh-ln2"><span className="trh-shine">топ результат</span></span>
          </h1>
          <p className="trh-hero-lead">Разберите тему на примерах и проверьте себя в коротком тесте. Или выберите репетитора и напишите ему напрямую.</p>
          <div className="trh-hero-btns p-home-paths">
            <Button to="/learn" size="lg" onClick={() => enter('learn')}>Разобраться с заданием</Button>
            <Button to="/teachers" size="lg" onClick={() => enter('search')}>Найти репетитора</Button>
            {canRequest && <Link className="p-home-request-link" to="/me/requests/new">Создать заявку</Link>}
          </div>
        </div>
        <div className="trh-hero-media">
          <img src={publicAssetPath('/images/hero-slide-3-1200.webp')} srcSet={publicAssetSrcSet('/images/hero-slide-3-640.webp 640w, /images/hero-slide-3-1200.webp 1200w')} alt="Ученица занимается за ноутбуком" width={640} height={480} fetchPriority="high" />
        </div>
      </section>

      <Section title="Как всё устроено" id="how" className="p-home-steps" reveal={false}>
        <Steps items={HOW_STEPS} revealOnScroll />
      </Section>

      {canRequest && (
        <Section className="p-home-assistant-wrap" reveal={false}>
          <div className="p-home-assistant">
            <div className="as-copy">
              <h2 className="h2 trh-h2">Ai-репет поможет с заданием</h2>
              <p className="cap">Спросите, как решить задачу или разобрать тему: Ai-репет объяснит по шагам. А если нужен живой репетитор, он подберёт анкеты и объяснит, почему они подходят.</p>
              <Button to="/assistant" size="lg" variant="line">Открыть Ai-репета</Button>
            </div>
            <AiArt />
          </div>
        </Section>
      )}

      <Section
        title="Топ репеты"
        reveal={false}
        action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}
      >
        <TutorShowcase query={tutors} />
      </Section>

      <Section title="Познакомьтесь до первого занятия" className="trh-intro" reveal={false}>
        <ol className="g16">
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
            alt="Ученик читает книгу рядом с большим замком"
            width={1536}
            height={1024}
            loading="lazy"
          />
          <div className="p-home-trust-copy">
            <h2 className="h2 trh-h2">Проверяем документы репетиторов</h2>
            <p className="muted">Новые анкеты отмечаем, пока они ждут проверки. Если репетитор подтвердил документы, в анкете появляется отметка «Документы проверены». А если по занятию возник вопрос, напишите в поддержку: поможем разобраться.</p>
          </div>
        </div>
      </Section>

      {canRequest && (
        <Section title="Расскажите, какая помощь нужна" className="p-home-request">
        <img
          className="p-home-journey-art"
          src={publicAssetPath('/images/learning-journey.svg')}
          alt="Ученик выбирает репетитора, занимается онлайн и радуется своему результату"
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

      <Section title="Вы репетитор? Найдём для вас учеников" className="trh-recruit" reveal>
        <Button to="/for-repetitor/" size="lg" block>Стать топ-репетом</Button>
      </Section>
    </PublicLayout>
  );
}
