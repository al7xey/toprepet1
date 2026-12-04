import { api, staticTutors } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Faq, Icon, IconButton, Section } from '../../ui';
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
        </div>
        <div className="trh-hero-media">
          <img src={publicAssetPath('/images/hero-slide-3-1200.webp')} srcSet={publicAssetSrcSet('/images/hero-slide-3-640.webp 640w, /images/hero-slide-3-1200.webp 1200w')} alt="Ученица занимается за ноутбуком" width={640} height={480} fetchPriority="high" />
        </div>
      </section>

      <Section title="Как всё устроено" id="how" className="p-home-steps" reveal={false}>
        <img
          className="p-home-journey-art"
          src={publicAssetPath('/images/learning-journey.svg')}
          alt="Ученик выбирает репетитора, занимается онлайн и радуется своему результату"
          width={1536}
          height={720}
          loading="lazy"
          decoding="async"
        />
        <ol className="p-home-journey-steps">
          {HOW_STEPS.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>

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
            alt="Ученик спокойно читает книгу рядом с большим замком — символ безопасной оплаты"
            width={1536}
            height={1024}
            loading="lazy"
          />
          <div className="p-home-trust-copy">
            <h2 className="h2 trh-h2">Поможем разобраться</h2>
            <p className="cap">Поддержка рядом, если возник вопрос по занятию.</p>
            <p className="muted">Оплата уроков проходит напрямую между учеником и репетитором. TopRepet не принимает и не удерживает эти деньги. Если возникнет спор, поддержка поможет связаться с преподавателем и разобраться; условия оплаты и возврата вы согласовываете с ним.</p>
          </div>
        </div>
      </Section>

      {canRequest && (
        <Section title="Расскажите, какая помощь нужна" className="p-home-request">
          <p>Подходящие репетиторы откликнутся на вашу заявку и предложат время и стоимость занятий.</p>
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
