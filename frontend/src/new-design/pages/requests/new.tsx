import { homeQuery } from '../../lib/home-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { subjects as allSubjects } from '../../../entities/lesson';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import type { CreateRequestInput } from '../../api/types';
import { validPriceRange } from '../../ui/filters';
import { AppLayout, PublicLayout } from '../../layout/layouts';
import { useSession } from '../../api/session';
import { rub } from '../../lib/format';
import { REQUEST_DESCRIPTION_LIMIT, textLength } from '../../lib/request-limits';
import { Button, Card, CardTitle, ConfirmDialog, FormError, Note, OptionChips, PageHeader, PriceRange, SelectField, SuccessOverlay, TextArea, TextField } from '../../ui';

import './new.css';

const OTHER = 'Другой предмет';
const SUBJECTS = allSubjects.filter((s) => s !== OTHER);
const LEVELS = ['Дошкольник', '1–4 класс', '5–9 класс', '10–11 класс', 'Студент', 'Взрослый'];
const OTHER_GOAL = 'Другое';
const GOALS = ['Подтянуть школьную программу', 'Подготовка к ОГЭ или ЕГЭ', 'Домашние задания', 'Разговорная практика', 'Работа и карьера', OTHER_GOAL];
// Самые частые предметы показываем сразу, остальные — по кнопке «Все».
const POPULAR = ['Математика', 'Русский язык', 'Английский язык', 'Обществознание', 'Информатика', 'Физика', 'Химия', 'Биология'];
const SCHEDULE = ['Будни утром', 'Будни днём', 'Будни вечером', 'Выходные'];
const BUDGET_LIMIT = 10000; // правый край ползунка бюджета: «10 000 ₽ и больше»

const DRAFT_KEY = 'toprepet-request-draft';
// A guest edit is local to this tab, not a pending transfer to the next signed-in account.
const GUEST_DRAFT_KEY = 'toprepet-guest-request-draft';
interface Draft { budgetDurationMin?: number | null; strictBudget?: boolean; picked: string[]; custom: string; level: string | null; goals: string[]; customGoal: string; budget: [number | null, number | null]; schedule: string[]; description: string }
function fromAssistant(input?: CreateRequestInput): Draft | null {
  if (!input || !Array.isArray(input.subjects) || (!input.subjects.length && !input.customSubject && !input.description)) return null;
  const picked = input.subjects.filter((s) => SUBJECTS.includes(s));
  const custom = [...new Set([input.customSubject, ...input.subjects.filter((s) => !SUBJECTS.includes(s))].filter(Boolean))].join(', ');
  const grade = Number(/^(\d+) класс/.exec(input.level)?.[1]);
  const level = grade >= 1 && grade <= 4 ? LEVELS[1] : grade >= 5 && grade <= 9 ? LEVELS[2] : grade >= 10 && grade <= 11 ? LEVELS[3] : LEVELS.includes(input.level) ? input.level : null;
  return { budgetDurationMin: input.budgetDurationMin ?? null, strictBudget: input.strictBudget, picked: custom ? [...picked, OTHER] : picked, custom, level,
    goals: input.goal ? [GOALS.includes(input.goal) ? input.goal : OTHER_GOAL] : [],
    customGoal: GOALS.includes(input.goal) ? '' : input.goal,
    budget: [input.budgetMin ?? null, input.budgetMax ?? null], schedule: input.schedule.filter((s) => SCHEDULE.includes(s)), description: input.description };
}
const readDraft = (owner?: string, key = DRAFT_KEY): Draft | null => {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Draft & { owner?: string };
    return !draft.owner || draft.owner === owner ? draft : null;
  } catch { return null; }
};
const saveDraft = (draft: Draft, owner?: string, key = DRAFT_KEY) => {
  try { sessionStorage.setItem(key, JSON.stringify({ ...draft, owner })); } catch { /* хранилище недоступно */ }
};
const dropDraft = (key = DRAFT_KEY) => { try { sessionStorage.removeItem(key); } catch { /* хранилище недоступно */ } };

/** Одна форма заявки для отдельной страницы и окна в профиле. */
export function RequestWizard({ onDone, embedded, onSignIn, assistantDraft }: { onDone: (id: string) => void; embedded?: boolean; onSignIn?: () => void; assistantDraft?: CreateRequestInput }) {
  // гость заполняет заявку сразу, а вход просим только перед публикацией: введённое ждёт в sessionStorage
  const { user } = useSession();
  const [prefill] = useState(() => fromAssistant(assistantDraft));
  const [draft] = useState(() => prefill ?? (embedded ? null : user ? readDraft(user.id) : readDraft(undefined, GUEST_DRAFT_KEY) ?? readDraft()));
  const [picked, setPicked] = useState<string[]>(draft?.picked ?? []);
  const [custom, setCustom] = useState(draft?.custom ?? '');
  const [allSubjects, setAllSubjects] = useState(false);
  const [level, setLevel] = useState<string | null>(draft?.level ?? null);
  const [goals, setGoals] = useState<string[]>(draft?.goals ?? []);
  const [customGoal, setCustomGoal] = useState(draft?.customGoal ?? '');
  const [published, setPublished] = useState<string | null>(null);
  const [discardDraft, setDiscardDraft] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(Boolean(draft && !prefill));
  const [budgetDuration, setBudgetDuration] = useState<number | null>(draft?.budgetDurationMin ?? null);
  const [strict, setStrict] = useState(draft?.strictBudget ?? false);
  const [[budgetMin, budgetMax], setBudget] = useState<[number | null, number | null]>(draft?.budget ?? [null, null]);
  const publishing = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const submitError = useRef<HTMLDivElement>(null);
  const submitAction = useRef<HTMLDivElement>(null);
  const budgetErrorId = useId();
  const descriptionTitle = useId();
  const [schedule, setSchedule] = useState<string[]>(draft?.schedule ?? []);
  const location = useLocation();
  const navigate = useNavigate();
  const entry = homeQuery(location.state);
  const [description, setDescription] = useState(draft?.description ?? entry);
  // A homepage suggestion is an initial value, not a default to restore on
  // reload. Consume it once, even when the student clears the entire form.
  useEffect(() => {
    if (embedded || !entry) return;
    const state = { ...location.state };
    delete state.homeQuery;
    void navigate(location.pathname + location.search + location.hash, {
      replace: true, state, preventScrollReset: true,
    });
  }, [embedded, entry, location, navigate]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation((input: Parameters<typeof api.createRequest>[0]) => api.createRequest(input));
  const hasOther = picked.includes(OTHER);
  const hasOtherGoal = goals.includes(OTHER_GOAL);
  const popular = POPULAR.filter((subject) => (SUBJECTS as readonly string[]).includes(subject));
  const standardSubjects = picked.filter((s) => s !== OTHER);
  const conflictingSubjects = picked.length > 1;
  const subjectOptions = allSubjects ? SUBJECTS : [...new Set([...popular, ...standardSubjects])];
  const goalText = [...goals.filter((g) => g !== OTHER_GOAL), ...(hasOtherGoal && customGoal.trim() ? [customGoal.trim()] : [])].join(', ');

  function firstStepErrors() {
    const found: Record<string, string> = {};
    if (!picked.length) found.subjects = 'Выберите один предмет';
    else if (picked.length > 1) found.subjects = 'Выберите один предмет';
    if (hasOther && !custom.trim()) found.custom = 'Напишите, какой предмет нужен';
    else if (hasOther && textLength(custom) > 120) found.custom = 'Название предмета должно быть не длиннее 120 символов';
    if (!level) found.level = 'Укажите, кто будет заниматься';

    if (hasOtherGoal && !customGoal.trim()) found.customGoal = 'Напишите свою цель';
    else if (textLength(goalText) > 200) found.customGoal = 'Общий текст целей должен быть не длиннее 200 символов';
    return found;
  }

  // Сохраняем и новую заявку вошедшего ученика. Окно и черновик ИИ не заменяют её.
  useEffect(() => {
    if (embedded || prefill || published) return;
    const key = user ? DRAFT_KEY : GUEST_DRAFT_KEY;
    if (!picked.length && !custom && !level && !goals.length && !customGoal &&
        budgetMin === null && budgetMax === null && !schedule.length && !description) {
      if (readDraft(user?.id, key)) dropDraft(key);
      return;
    }
    saveDraft({ strictBudget: strict && !!budgetMax, budgetDurationMin: budgetDuration, picked, custom, level, goals, customGoal, budget: [budgetMin, budgetMax], schedule, description }, user?.id, key);
  }, [embedded, prefill, user, published, strict, budgetDuration, picked, custom, level, goals, customGoal, budgetMin, budgetMax, schedule, description]);

  // Не оставляем ошибку предыдущей попытки рядом с уже исправленными данными.
  const clear = (...keys: string[]) => {
    setErrors((current) => keys.some((key) => current[key]) ? Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))) : current);
    if (create.error) create.reset();
  };
  useEffect(() => {
    if (!create.error || create.pending) return;
    const active = document.activeElement;
    if (active && active !== document.body && !submitAction.current?.contains(active)) return;
    const error = submitError.current;
    const actions = submitAction.current;
    if (!error) return;
    error.focus({ preventScroll: true });
    // The error is announced, but retry must also be on screen immediately:
    // centring a short message can leave the buttons below the task viewport.
    const pane = wrap.current?.closest('dialog, .trk-task-viewport main');
    const height = pane && getComputedStyle(pane).overflowY !== 'visible' ? pane.clientHeight : window.innerHeight;
    if (actions && actions.getBoundingClientRect().bottom - error.getBoundingClientRect().top + 16 <= height) {
      actions.scrollIntoView({ block: 'end', inline: 'nearest', behavior: 'instant' });
    } else {
      error.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
    }
  }, [create.error, create.pending]);

  // Только по попытке отправки: не уводим фокус при исправлении соседнего поля.
  const focusError = useRef(false);
  useEffect(() => {
    if (!focusError.current) return;
    focusError.current = false;
    const error = wrap.current?.querySelector('.trk-error');
    const group = error?.closest('.trk-field, .trk-form');
    const control = group?.querySelector<HTMLElement>('fieldset button[aria-pressed], input:not([type="range"]), select, textarea');
    control?.focus({ preventScroll: true });
    (control ?? error)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [errors]);

  const check = () => {
    const found: Record<string, string> = firstStepErrors();
    if (!validPriceRange(budgetMin, budgetMax, BUDGET_LIMIT)) found.budget = 'Укажите суммы от 0 до 10 000 ₽. Нижняя граница не должна превышать верхнюю';
    if (strict && budgetMax && !budgetDuration) found.budgetDuration = 'Выберите длительность для строгого бюджета';
    if (!description.trim()) found.description = 'Опишите задачу';
    else if (textLength(description) > REQUEST_DESCRIPTION_LIMIT) found.description = `Сократите описание до ${REQUEST_DESCRIPTION_LIMIT} символов`;
    focusError.current = Object.keys(found).length > 0;
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const resetDraft = () => {
    setPicked([]); setCustom(''); setAllSubjects(false); setLevel(null); setGoals([]); setCustomGoal('');
    setBudget([null,null]); setBudgetDuration(null); setStrict(false); setSchedule([]); setDescription('');
    setErrors({}); create.reset(); setRestoredDraft(false); setDiscardDraft(false);
    dropDraft(user ? DRAFT_KEY : GUEST_DRAFT_KEY);
    if(!user&&readDraft())dropDraft(DRAFT_KEY);
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView({block:'start',behavior:'instant'});
  };
  const next = async () => {
    if (publishing.current || !check()) return;
    if (onSignIn) {
      saveDraft({ strictBudget: strict && !!budgetMax, budgetDurationMin: budgetDuration, picked, custom, level, goals, customGoal, budget: [budgetMin, budgetMax], schedule, description });
      dropDraft(GUEST_DRAFT_KEY);
      onSignIn();
      return;
    }
    publishing.current = true;
    const created = await create.run({
      subjects: picked.filter((s) => s !== OTHER), customSubject: hasOther ? custom.trim() : '',
      strictBudget: strict && !!budgetMax, budgetDurationMin: budgetMax || budgetMin ? budgetDuration : null, goal: goalText, level: level ?? '', budgetMin, budgetMax, schedule, description: description.trim(),
    }).finally(() => { publishing.current = false; });
    if (created) {
      if (!embedded && !prefill) dropDraft();
      setPublished(created.id);
    }
  };


  return (
    <div ref={wrap} className={`trk-wizard p-request-wizard${embedded ? ' embedded' : ''}`}>
      {!embedded && <PageHeader center title="Создать заявку" titleRef={heading} back={onSignIn ? { to: '/', label: 'На главную' } : { to: '/me/requests', label: 'Мои заявки' }} />}
      {prefill && <Note tone="plain" icon="check">Проверьте черновик помощника. Можно изменить любое поле. Заявка появится только после нажатия «Опубликовать».</Note>}
      {restoredDraft && !published && !embedded && !create.pending && <Note tone="plain" icon="check" action={<Button variant="line" size="s" onClick={()=>setDiscardDraft(true)}>Очистить черновик</Button>}>Черновик сохранен. Заявка еще не опубликована.</Note>}
      <ConfirmDialog open={discardDraft} title="Очистить черновик заявки?" text="Введенные данные будут удалены только из этого черновика." confirmLabel="Очистить" onClose={()=>setDiscardDraft(false)} onConfirm={resetDraft} />
      <fieldset className="trk-account trk-request-fields p-request-step" aria-label="Данные заявки" disabled={create.pending}>
        <Card className="p-request-wide">
          <div className="trk-form">
            <div className="trk-card-head">
              <CardTitle>Предмет</CardTitle>
              <Button variant="line" size="s" className="p-request-subject-toggle" aria-expanded={allSubjects} onClick={() => setAllSubjects((v) => !v)}>{allSubjects ? 'Свернуть' : 'Все'}</Button>
            </div>
            {errors.subjects && <span role="alert" className="trk-error">{errors.subjects}</span>}
            {conflictingSubjects && <p className="muted sm">В черновике несколько предметов: {picked.map(value=>value===OTHER&&custom.trim()?custom.trim():value).join(', ')}. Выберите один для этой заявки.</p>}
            <OptionChips options={subjectOptions} value={conflictingSubjects?null:standardSubjects[0] ?? null} onChange={(v) => { setPicked(v ? [v] : []); clear('subjects'); }} />
            <div className="p-request-custom-subject">
              <span className="muted sm">Один предмет · 7 дней с возможностью продлить.</span>
              <Button variant="line" size="s" className="p-request-custom-toggle" aria-pressed={hasOther && !conflictingSubjects} onClick={() => {
                setPicked((current) => current.includes(OTHER) && current.length===1 ? [] : [OTHER]);
                clear('subjects', 'custom');
              }}>{OTHER}</Button>
              {hasOther && !conflictingSubjects && <TextField label="Какой предмет" value={custom} onChange={(e) => { setCustom(e.target.value); clear('custom'); }} error={errors.custom} placeholder="Например, шахматы" hint="До 120 символов. Заявку со своим предметом увидят все репетиторы." />}
            </div>
          </div>
        </Card>
        <Card className="p-request-core">
          <div className="trk-form">
            <CardTitle>Кто будет заниматься</CardTitle>
            {errors.level && <span role="alert" className="trk-error">{errors.level}</span>}
            <OptionChips options={LEVELS} value={level} onChange={(v) => { setLevel(v); clear('level'); }} />
          </div>
        </Card>
        <Card className="p-request-core">
          <div className="trk-form">
            <div className="p-request-field-title">
              <h3 id={descriptionTitle} className="trk-cardtitle">Описание задачи</h3>
              <span className="p-request-count muted sm" aria-label={'Символов: '+textLength(description)+' из '+REQUEST_DESCRIPTION_LIMIT}>{textLength(description)} из {REQUEST_DESCRIPTION_LIMIT}</span>
            </div>
            <TextArea aria-labelledby={descriptionTitle} required rows={4} value={description} onChange={(e) => { setDescription(e.target.value); clear('description'); }} error={errors.description} hint="Тема, сроки, что не получается. Без телефонов и ссылок." />
          </div>
        </Card>
        <Card className="p-request-wide">
          <div className="trk-form">
            <CardTitle>Цель</CardTitle>
            <span className="muted sm">Необязательно, можно выбрать несколько</span>
            {errors.goal && <span role="alert" className="trk-error">{errors.goal}</span>}
            <OptionChips multiple options={GOALS} value={goals} onChange={(v) => { setGoals(v); clear('goal'); }} />
            {hasOtherGoal && <TextField label="Своя цель" value={customGoal} onChange={(e) => { setCustomGoal(e.target.value); clear('customGoal', 'goal'); }} error={errors.customGoal} placeholder="Например, подготовка к олимпиаде" hint="До 200 символов вместе с остальными целями." />}
          </div>
        </Card>
        <Card className="p-request-optional">
          <div className="trk-form">
            <div className="p-request-field-title"><CardTitle>Удобное время</CardTitle><span className="muted sm">Необязательно</span></div>
            {errors.schedule && <span role="alert" className="trk-error">{errors.schedule}</span>}
            <OptionChips multiple options={SCHEDULE} value={schedule} onChange={(v) => { setSchedule(v); clear('schedule'); }} />
          </div>
        </Card>
        <Card className="p-request-optional">
          <div className="trk-form">
            <div className="p-request-field-title"><CardTitle>Бюджет за урок, ₽</CardTitle><span className="muted sm">Необязательно</span></div>
            <PriceRange openUpperEnd min={budgetMin} max={budgetMax} limit={BUDGET_LIMIT} ceiling={BUDGET_LIMIT} label="Бюджет" errorId={errors.budget ? budgetErrorId : undefined} bounds={{ min: 0, max: BUDGET_LIMIT }} onChange={(lo, hi) => { setBudget([lo, hi]); if(!hi)setStrict(false); if(!lo&&!hi)setBudgetDuration(null); clear('budget', ...(!hi ? ['budgetDuration'] : [])); }} />
            <span className="muted sm">Правый край — без лимита. Точный предел — в поле.</span>
            {(!!budgetMin || !!budgetMax) && <SelectField label="Длительность урока для бюджета" error={errors.budgetDuration} value={String(budgetDuration ?? '')}
              onChange={(e) => {setBudgetDuration(e.target.value ? Number(e.target.value) : null);clear('budgetDuration');}}
              options={[{value:'',label:'Не указана'},...[30,45,60,90,120].map(n=>({value:String(n),label:n+' мин'}))]} />}
            {!!budgetMax && <div className="trk-actions request-budget-mode">
              <Button size="s" variant="line" aria-pressed={strict} onClick={() => setStrict(true)}>Строго до {rub(budgetMax)}</Button>
              <Button size="s" variant="line" aria-pressed={!strict} onClick={() => { setStrict(false); clear('budgetDuration'); }}>Готов обсудить</Button>
            </div>}
            {errors.budget && <span id={budgetErrorId} className="trk-error">{errors.budget}</span>}
          </div>
        </Card>
      </fieldset>
      {onSignIn && <Note tone="plain" icon="user">После входа вы сможете проверить и опубликовать черновик.</Note>}
      {create.error && <div ref={submitError} tabIndex={-1} className={create.errorCode === 'plus_required' ? 'p-request-submit-error plan-surface plan-surface--plus student-limit-offer' : 'p-request-submit-error'}>
        <FormError error={create.errorCode === 'plus_required' ? 'На Free доступна одна активная заявка. Закройте прежнюю или выберите Plus для нескольких предметов.' : create.error} />
        {create.errorCode === 'plus_required' && !!user && !embedded && !prefill && <nav className="p-request-limit-actions" aria-label="Варианты для заявки">
          <Button size="s" variant="line" to="/me/requests">Мои заявки</Button>
          <Button size="s" variant="line" to="/account/subscription?product=plus&from=new-request">Оформить Plus</Button>
        </nav>}
      </div>}
      <output className={create.pending ? 'p-request-pending sm muted' : 'trk-sr'}>{create.pending ? 'Публикуем заявку…' : ''}</output>
      <div ref={submitAction} className="trk-actions trk-wizard-actions">
        <Button size="lg" onClick={next} loading={create.pending}>{onSignIn ? 'Войти' : create.pending ? 'Публикуем заявку…' : 'Опубликовать'}</Button>
      </div>
      {published && <SuccessOverlay title="Заявка опубликована" text="Отклики можно посмотреть в разделе «Мои заявки»" onDone={() => onDone(published)} />}
    </div>
  );
}

export default function NewRequestPage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const { pathname, state } = useLocation();
  const done = (id: string) => void navigate(`/me/requests/${id}`, { replace: true });
  if (!user) return <PublicLayout><RequestWizard onDone={done} assistantDraft={state?.assistantDraft} onSignIn={() => void navigate(`/login?next=${encodeURIComponent(pathname)}`)} /></PublicLayout>;
  return <AppLayout role="student"><RequestWizard key={user.id} onDone={done} assistantDraft={state?.assistantDraft} /></AppLayout>;
}
