import { useState } from 'react';
import './home-visual.css';
import { api, staticTutors, studentPriceOf } from '../../api';
import { homeFor, useSession } from '../../api/session';
import { useQuery } from '../../api/hooks';
import { PublicLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import { Button, Faq, IconButton, Panel, Section, Steps } from '../../ui';
import { TutorShowcase } from '../../ui/tutor-showcase';
import { TUTOR_FAQ, TUTOR_STEPS } from './content';
import { publicAssetPath, publicAssetSrcSet } from '../../../shared/lib/public-assets';

/** Калькулятор: комиссии нет, ученик платит ровно цену репетитора. */
function PriceCalc() {
  const [price, setPrice] = useState(2000);
  const student = studentPriceOf(price);
  return (
    <div className="card trk-card pad-md trk-calc">
      <div className="trk-calc-row">
        <label htmlFor="example-price">Цена занятия</label>
        <b className="tn trk-calc-price">{rub(price)}</b>
      </div>
      <input id="example-price" type="range" min={500} max={5000} step={100} value={price} onChange={(e) => setPrice(Number(e.target.value))} aria-valuetext={rub(price)} aria-describedby="price-hint" className="trk-range" />
      <p className="muted" id="price-hint">Это пример. Цена в анкете не изменится.</p>
      <div className="trk-calc-row"><span>Комиссия за урок</span><b className="tn">{rub(student - price)}</b></div>
      <div className="trk-calc-row trk-calc-total"><span>Ученик заплатит вам</span><b className="tn">{rub(student)}</b></div>
    </div>
  );
}

export default function TutorsLandingPage() {
  const { user } = useSession();
  const entryHref = user ? homeFor(user.role) : '/signup?role=tutor';
  const entryLabel = user?.role === 'tutor' ? 'Мой кабинет' : user ? 'Перейти в кабинет' : 'Создать анкету';
  const canReadRequests = user?.role === 'tutor';
  const first = staticTutors().slice(0, 6);
  const tutors = useQuery('tutors-landing', () => api.listTutors({ limit: 6 }).then((p) => p.items), first.length ? first : undefined);
  return (
    <PublicLayout>
      <section className="trh-hero" aria-labelledby="hero-title">
        <div className="trh-hero-text">
          <h1 id="hero-title" className="hero-h trh-hero-h">
            Разместите анкету <span>репетитора</span>
          </h1>
          <p className="trh-hero-lead">Размещение бесплатно, карта не нужна. Ученики смогут написать вам или занять свободное время в расписании.</p>
          <div className="trh-hero-btns">
            <Button to={entryHref} size="lg" className="trh-cta">{entryLabel}</Button>
            <Button variant="line" size="lg" onClick={() => document.getElementById("pricing")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}>Цена и условия</Button>
          </div>
        </div>
        <div className="trh-hero-media">
          <img src={publicAssetPath('/images/for-repetitor-hero-1200.webp')} srcSet={publicAssetSrcSet('/images/for-repetitor-hero-640.webp 640w, /images/for-repetitor-hero-1200.webp 1200w')} sizes="(min-width:1440px) 640px, (min-width:761px) 46vw, calc(100vw - 32px)" alt="" width={1200} height={900} fetchPriority="high" />
        </div>
      </section>

      <Section title="Как начать" reveal><Steps items={TUTOR_STEPS} revealOnScroll /></Section>

      <section id="pricing" className="trk-split trk-price" aria-labelledby="price-title">
        <div className="trh-sec" style={{ flex: '1 1 420px', minWidth: 0 }}>
          <h2 id="price-title" className="h2 trh-h2">Цена занятия без комиссии</h2>
          <p className="cap u-fs18">Вы назначаете цену и договариваетесь с учеником об оплате напрямую. TopRepet не удерживает часть стоимости урока.</p>
        </div>
        <div className="trk-calc-wrap"><PriceCalc /></div>
      </section>


      {canReadRequests && (
        <Panel>
          <div className="trk-split">
            <div className="trh-sec u-mw560">
              <h2 className="trh-panel-h">Заявки учеников</h2>
              <p className="muted">Сравните цели, бюджет и расписание учеников. Откликайтесь, если можете помочь.</p>
            </div>
            <Button to="/requests" size="lg">Смотреть заявки</Button>
          </div>
        </Panel>
      )}

      <Section reveal title="Анкеты в каталоге" action={<IconButton icon="arrow" label="Все репетиторы" to="/teachers" />}><TutorShowcase query={tutors} /></Section>

      <Panel>
        <div className="trh-sec u-start">
          <h2 className="trh-panel-h u-mw620">Расскажите, как вы преподаёте</h2>
          <p className="muted u-mw560">Добавьте пример задачи и объясните, как вы её разбираете. Так ученику проще выбрать преподавателя.</p>
          <Button to={entryHref} size="lg">{entryLabel}</Button>
        </div>
      </Panel>

      <Section title="Вопросы и ответы" reveal><Faq items={TUTOR_FAQ} /></Section>
    </PublicLayout>
  );
}
