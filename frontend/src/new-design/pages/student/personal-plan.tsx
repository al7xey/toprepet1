import '../shared/subscription-cta.css';
import {DisclosureSummary} from '../../ui/disclosure';
import { previewPrice } from '../../lib/product-terms';
import { PracticePreferences } from './practice-preferences';
import { PreviewCheckout } from '../shared/preview-checkout';
import { useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { Button, Card, FormError, SelectField } from '../../ui';

const date = (iso: string) => new Date(iso).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const outcomes = { correct: 'Верно', wrong: 'Повторим завтра', skipped: 'Пропущено · повторим завтра' };

export function PersonalPlan({ student,full=false }: { student: string;full?:boolean }) {
  const plan = useQuery('practice-' + student, () => api.practice!());
  const [confirm, setConfirm] = useState(false);
  const data = plan.data;
  const change = useMutation(async (action: string, fields: Record<string, unknown> = {}) => {
    const updated = await api.practice!({ action, revision: data?.revision, ...fields });
    plan.setData(updated);
    setConfirm(false);
  });
  if (plan.error) return <Button variant="line" onClick={plan.reload}>Загрузить план ещё раз</Button>;
  if (change.errorCode === 'practice_stale') return <section className="personal-plan" aria-label="Персональная подготовка"><Card><div className="trk-form">
    <FormError error={change.error}/>
    <Button variant="line" onClick={()=>{setConfirm(false);change.reset();plan.reload();}}>Обновить план</Button>
  </div></Card></section>;
  if (plan.loading) return full ? <output>Загружаем подготовку…</output> : null;
  if (!data) return full ? <Card><p>Персональный план пока недоступен. Обычные тесты бесплатны.</p><Button to="/learn" variant="line">Открыть тесты</Button></Card> : null;
  const { active, topics, trialEnd, paidEnd, receipt, practice, feedback } = data;
  const subjects = [...new Set(topics.map(t => t.subject))];
  const q = practice?.question;
  const selected = topics.find(t => t.key === data.topic);
  return <section className="personal-plan" aria-label="Персональная подготовка">
    <Card>
      <div className="trk-form">
        <h2 className="trk-cardtitle">{active ? 'Продолжить подготовку' : `Plus · ${previewPrice.plus} ₽ за 30 дней`}</h2>
        {!active && <>
          <p>Тренировки по выбранной теме и повторение ошибок. Обычные тесты бесплатны.</p>
          <details><DisclosureSummary>Доступные предметы · {subjects.length}</DisclosureSummary><p>{subjects.join(', ')}</p></details>
          {data.salesOpen !== false && !trialEnd && <div className="p-subscription-trial"><p className="muted sm">30 дней бесплатно, без карты и автосписаний.</p><Button className="p-subscription-cta" disabled={change.pending} onClick={() => void change.run('trial')}>Попробовать Plus</Button></div>}
        </>}
        {active && <>
          <SelectField label="Что хотите освоить?" value={data.topic} disabled={change.pending}
            options={[{ value: '', label: 'Выберите тему' }, ...topics.map(t => ({ value: t.key, label: t.subject + ' · ' + t.title }))]}
            onChange={event => { if (event.target.value) void change.run('choose', { topic: event.target.value }); }} />
          {practice && <div className="trk-form">
            <p className="muted">Новые задания · {practice.seen} из {practice.total} · Верно с первого раза {practice.newCorrect} · Ошибки {practice.errors} · Пропуски {practice.skips}</p>
            {feedback && <output className="personal-feedback"><b>{outcomes[feedback.outcome]}</b> · {feedback.correct}<br/>{feedback.explanation}</output>}
            {q ? <div className="trk-form" key={data.revision}>
              <span className="muted">{q.repeat ? 'Новый пример по теме' : 'Задача на сегодня'} · {selected?.title}</span>
              <strong>{q.prompt}</strong>
              <div className="trk-actions">
                {q.options.map((option, index) => <Button key={index} variant="line" disabled={change.pending}
                  onClick={() => void change.run('answer', { choice: index, version: q.version, position: q.position, exampleKey: q.exampleKey })}>{option}</Button>)}
                <Button size="s" variant="line" disabled={change.pending}
                  onClick={() => void change.run('answer', { choice: null, version: q.version, position: q.position, exampleKey: q.exampleKey })}>Пропустить</Button>
              </div>
            </div> : <p>{practice.repeatBankExhausted ? 'Новых примеров по этой теме пока нет. Ошибки сохранены.' : practice.nextRepeat ? 'Следующий повтор ' + date(practice.nextRepeat) : 'Тема пройдена. Выберите следующую тему.'}</p>}
          </div>}
        </>}
        {data.schedule&&(full?<PracticePreferences schedule={data.schedule} active={active} pending={change.pending} topic={data.topic} full
          save={(action,body)=>{void change.run(action,body??{});}}/>:<>
          {data.schedule.resumeOn&&<p>Следующее занятие · {data.schedule.resumeOn}</p>}
          {data.schedule.minutes&&active&&!data.schedule.resumeOn&&<p>На сегодня выделено {data.schedule.minutes} мин.</p>}
          <Button variant="line" to="/me/practice">Открыть мой план</Button>
        </>)}
        {data.requests.length > 1 && <SelectField label={active ? 'Какую заявку оставить после окончания Plus?' : 'Активная заявка'}
          value={data.requests.some(r => r.id === data.preferred) ? data.preferred : data.requests[0].id}
          options={data.requests.map(r => ({ value: r.id, label: r.label }))}
          onChange={event => void change.run('prefer', { request: event.target.value })} disabled={change.pending} />}
        {change.error && <FormError error={change.error} />}
        <details>
          <DisclosureSummary>{active ? 'Условия Plus и настройки' : 'Тестовая покупка'}</DisclosureSummary>
          <div className="trk-form">
            {paidEnd && <p>Оплаченный период до {date(paidEnd)}</p>}
            {trialEnd && <p>Окончание пробного периода · {date(trialEnd)}</p>}
            <p>Тестовый стенд. Без списаний и автопродления.</p>
        <Button variant="line" to="/account/subscription">Доступ и история заказов</Button>
            {api.previewOrder && <PreviewCheckout product="plus" price={previewPrice.plus} onConfirmed={plan.reload} salesOpen={data.salesOpen} />}
            {receipt && <output>Тестовый чек № {receipt.id} · {receipt.amount} ₽ · до {date(receipt.until)}</output>}
            {data.topic && (confirm ? <>
              <p>Удалить результаты всех персональных тренировок? История обычных тестов сохранится.</p>
              <div className="trk-actions"><Button variant="line" onClick={() => setConfirm(false)}>Отмена</Button>
                <Button variant="danger" disabled={change.pending} onClick={() => void change.run('clear')}>Удалить</Button></div>
            </> : <Button variant="line" onClick={() => setConfirm(true)}>Очистить историю тренировок</Button>)}
          </div>
        </details>
      </div>
    </Card>
  </section>;
}
