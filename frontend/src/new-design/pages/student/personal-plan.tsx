import '../shared/subscription-cta.css';
import {DisclosureSummary} from '../../ui/disclosure';
import { previewPrice } from '../../lib/product-terms';
import { PracticePreferences } from './practice-preferences';
import { PreviewCheckout } from '../shared/preview-checkout';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api';
import type { PersonalPractice } from '../../api/types';
import { useNow } from '../../lib/useNow';
import { useMutation, useQuery } from '../../api/hooks';
import { Button, Card, FormError, LoadingList, SelectField } from '../../ui';
import { civilDateLabel, learnerDateTime } from '../../lib/format';

const outcomes = { correct: 'Верно', wrong: 'Повторим завтра', skipped: 'Пропущено · повторим завтра' };

export function PersonalPlan({ student, timezone, full=false, onAccess }: { student: string; timezone: string; full?:boolean; onAccess?:(summary:{owner:string; text:string})=>void }) {
  const plan = useQuery('practice-' + student, () => api.practice!());
  const [confirm, setConfirm] = useState(false);
  const data = plan.data;
  const now = useNow();
  const checked = useRef<string | null>(null);
  const [deniedSnapshot, setDeniedSnapshot] = useState<PersonalPractice | null>(null);
  const blocked = deniedSnapshot !== null && deniedSnapshot === data;
  const date = (iso: string) => learnerDateTime(iso, timezone);
  const change = useMutation(async (action: string, fields: Record<string, unknown> = {}) => {
    if (plan.loading || plan.error || blocked || !data) return;
    try {
      const updated = await api.practice!({ action, revision: data.revision, ...fields });
      plan.setData(updated);
      setConfirm(false);
    } catch (error) {
      // Do not continue training with a snapshot for which the server just denied access.
      // Re-read once; never replay the answer or other mutation automatically.
      if (error instanceof ApiError && error.status === 403) {
        setDeniedSnapshot(data);
        setConfirm(false);
        plan.reload();
      }
      throw error;
    }
  });
  const repeatAt = data?.practice?.nextRepeat ? Date.parse(data.practice.nextRepeat) : NaN;
  const ends = [data?.trialEnd, data?.paidEnd].flatMap(value => {
    const timestamp = value ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) ? [timestamp] : [];
  });
  const endsAt = ends.length ? Math.max(...ends) : NaN;
  const repeatDue = !!data?.active && !data.practice?.question && repeatAt <= now;
  const accessDue = !!data?.active && endsAt <= now;
  const {loading: reloading, error: loadError, reload: reloadPlan} = plan;
  const refreshKey = accessDue ? `${student}:access:${endsAt}` : repeatDue ? `${student}:repeat:${repeatAt}` : null;
  useEffect(() => {
    if (!refreshKey || reloading || loadError || change.pending || blocked || checked.current === refreshKey) return;
    checked.current = refreshKey;
    reloadPlan();
  }, [refreshKey, reloading, loadError, change.pending, blocked, reloadPlan]);
  useEffect(() => {
    if (!onAccess) return;
    let text = 'Проверяем доступ Plus…';
    if (plan.error || blocked) text = 'Проверить доступ Plus и чеки';
    else if (!plan.loading && data) {
      const paid = data.paidEnd && Date.parse(data.paidEnd)>now;
      const until = paid ? data.paidEnd : data.trialEnd;
      const end = until ? learnerDateTime(until,timezone) : null;
      text = data.active ? (end ? (paid ? 'Plus оплачен до ' : 'Пробный Plus до ') + end : 'Plus активен')
        : data.salesOpen === false ? 'Новые подключения приостановлены'
        : 'Free · Plus за ' + previewPrice.plus + ' ₽ / 30 дней';
    }
    onAccess({owner:student,text});
  },[onAccess,student,timezone,data,blocked,plan.error,plan.loading,now]);
  // A stale local snapshot must never be shown once access is denied.
  const permanent = plan.status === 401 || plan.status === 403 || plan.status === 404;
  if (permanent || !data) return <section className="personal-plan" aria-label="Персональная подготовка"><Card><div className="trk-form">
    <h2 className="trk-cardtitle">Мой план подготовки</h2>
    {plan.loading ? <LoadingList rows={2} height={56}/> :
      permanent || !plan.error ? <><p>{permanent ? 'План подготовки недоступен.' : 'Персонального плана пока нет.'} Обычные тесты бесплатны.</p><Button to="/learn" variant="line">Открыть тесты</Button></> :
      <><p role="alert">Не удалось загрузить план. Попробуйте ещё раз.</p><Button onClick={plan.reload}>Загрузить план ещё раз</Button></>}
  </div></Card></section>;
  if (change.errorCode === 'practice_stale') return <section className="personal-plan" aria-label="Персональная подготовка"><Card><div className="trk-form">
    <FormError error={change.error}/>
    <Button variant="line" onClick={()=>{setConfirm(false);change.reset();plan.reload();}}>Обновить план</Button>
  </div></Card></section>;
  const { active, topics, trialEnd, paidEnd, receipt, practice, feedback } = data;
  const busy = change.pending || plan.loading || !!plan.error || blocked;
  const subjects = [...new Set(topics.map(t => t.subject))];
  const q = practice?.question;
  const nextRepeat = practice?.nextRepeat ? date(practice.nextRepeat) : null;
  const period = paidEnd && Date.parse(paidEnd) > now ? {status:'Plus оплачен', end:paidEnd}
    : trialEnd && Date.parse(trialEnd) > now ? {status:'Пробный Plus', end:trialEnd} : null;
  const selected = topics.find(t => t.key === data.topic);
  return <section className="personal-plan" aria-label="Персональная подготовка">
    <Card className={!blocked && !active ? 'plan-surface plan-surface--plus' : undefined}>
      <div className="trk-form">
        <h2 className="trk-cardtitle">{blocked ? 'Мой план подготовки' : active ? 'Продолжить подготовку' : `Plus · ${previewPrice.plus} ₽ за 30 дней`}</h2>
        {plan.loading && <output>Обновляем план подготовки…</output>}
        {plan.error && <div className="trk-form"><p role="alert">{blocked ? 'Не удалось проверить доступ к подготовке.' : 'Не удалось обновить план.'} Попробуйте ещё раз.</p><Button variant="line" onClick={plan.reload}>Загрузить план ещё раз</Button></div>}
        {!blocked && !active && <>
          <p>Тренировки по выбранной теме и повторение ошибок. Обычные тесты бесплатны.</p>
          <Button size="s" variant="line" to="/learn">К бесплатным тестам</Button>
          <details><DisclosureSummary>Доступные предметы · {subjects.length}</DisclosureSummary><p>{subjects.join(', ')}</p></details>
          {data.salesOpen !== false && !trialEnd && <div className="p-subscription-trial"><p className="muted sm">30 дней бесплатно, без карты и автосписаний.</p><Button className="p-subscription-cta" disabled={busy} onClick={() => void change.run('trial')}>Попробовать Plus</Button></div>}
        </>}
        {!blocked && active && <>
          {period && !busy && <p className="muted sm">{period.status} до <time dateTime={period.end}>{date(period.end)}</time>. Без автопродления.</p>}
          <SelectField label="Что хотите освоить?" value={data.topic} disabled={busy}
            options={[{ value: '', label: 'Выберите тему' }, ...topics.map(t => ({ value: t.key, label: t.subject + ' · ' + t.title }))]}
            onChange={event => { if (event.target.value) void change.run('choose', { topic: event.target.value }); }} />
          {practice && <div className="trk-form">
            <div className="practice-progress"><p>Новые задания · {practice.seen} из {practice.total}</p><progress aria-label="Пройдено новых заданий" value={practice.seen} max={Math.max(1,practice.total)} /><dl><div><dt>Верно с первого раза</dt><dd>{practice.newCorrect}</dd></div><div><dt>Ошибки</dt><dd>{practice.errors}</dd></div><div><dt>Пропуски</dt><dd>{practice.skips}</dd></div></dl></div>
            {feedback && <output className="personal-feedback"><b>{outcomes[feedback.outcome]}</b> · {feedback.correct}<br/>{feedback.explanation}</output>}
            {q ? <div className="trk-form" key={data.revision}>
              <span className="muted">{q.repeat ? 'Новый пример по теме' : 'Задача на сегодня'} · {selected?.title}</span>
              <strong>{q.prompt}</strong>
              <div className="trk-actions">
                {q.options.map((option, index) => <Button key={index} variant="line" disabled={busy}
                  onClick={() => void change.run('answer', { choice: index, version: q.version, position: q.position, exampleKey: q.exampleKey })}>{option}</Button>)}
                <Button size="s" variant="line" disabled={busy}
                  onClick={() => void change.run('answer', { choice: null, version: q.version, position: q.position, exampleKey: q.exampleKey })}>Пропустить</Button>
              </div>
            </div> : <p>{practice.repeatBankExhausted ? 'Новых примеров по этой теме пока нет. Ошибки сохранены.' : practice.nextRepeat ? nextRepeat ? <>Следующий повтор · <time dateTime={practice.nextRepeat}>{nextRepeat}</time></> : 'Время следующего повтора пока неизвестно.' : 'Тема пройдена. Выберите следующую тему.'}</p>}
            {repeatDue && !q && <Button variant="line" disabled={busy} onClick={plan.reload}>Обновить задания</Button>}
          </div>}
        </>}
        {data.schedule&&<div hidden={blocked}>{full?<PracticePreferences schedule={data.schedule} active={active} pending={busy} topic={data.topic} full
          save={(action,body)=>{if(!busy)void change.run(action,body??{});}}/>:<>
          {data.schedule.resumeOn&&<p>Следующее занятие · <time dateTime={data.schedule.resumeOn}>{civilDateLabel(data.schedule.resumeOn) ?? 'Дата уточняется'}</time></p>}
          {data.schedule.minutes&&active&&!data.schedule.resumeOn&&<p>На сегодня выделено {data.schedule.minutes} мин.</p>}
        </>}</div>}
        {!blocked && change.error && <FormError error={change.error} />}
        {!blocked && <details>
          <DisclosureSummary>{active ? 'Условия Plus и настройки' : 'Условия Plus и оформление'}</DisclosureSummary>
          <div className="trk-form">
            {paidEnd && <p>Оплаченный период до {date(paidEnd) ?? 'Дата уточняется'}</p>}
            {trialEnd && <p>Окончание пробного периода · {date(trialEnd) ?? 'Дата уточняется'}</p>}
            <p>Тестовый стенд. Без списаний и автопродления.</p>
        <Button variant="line" to="/account/subscription">Доступ и история заказов</Button>
            {api.previewOrder && <PreviewCheckout eligibleForNewOrder={!active} product="plus" price={previewPrice.plus} onConfirmed={plan.reload} salesOpen={data.salesOpen} />}
            {receipt && <output>Тестовый чек № {receipt.id} · {receipt.amount} ₽ · до {date(receipt.until) ?? 'Дата уточняется'}</output>}
            {data.topic && (confirm ? <>
              <p>Удалить результаты всех персональных тренировок? История обычных тестов сохранится.</p>
              <div className="trk-actions"><Button variant="line" onClick={() => setConfirm(false)}>Отмена</Button>
                <Button variant="danger" disabled={busy} onClick={() => void change.run('clear')}>Удалить</Button></div>
            </> : <Button variant="line" disabled={busy} onClick={() => setConfirm(true)}>Очистить историю тренировок</Button>)}
          </div>
        </details>}
      </div>
    </Card>
  </section>;
}
