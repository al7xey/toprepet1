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
import { useStep } from '../../lib/use-step';
import { REQUEST_DESCRIPTION_LIMIT, textLength } from '../../lib/request-limits';
import { Button, Card, CardTitle, FormError, Note, OptionChips, PageHeader, PriceRange, SuccessOverlay, TextArea, TextField } from '../../ui';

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
interface Draft { picked: string[]; custom: string; level: string | null; goals: string[]; customGoal: string; budget: [number | null, number | null]; schedule: string[]; description: string }
function fromAssistant(input?: CreateRequestInput): Draft | null {
  if (!input?.subjects?.length) return null;
  const picked = input.subjects.filter((s) => SUBJECTS.includes(s));
  const custom = input.subjects.filter((s) => !SUBJECTS.includes(s)).join(', ').slice(0, 120);
  const grade = Number(/^(\d+) класс/.exec(input.level)?.[1]);
  const level = grade >= 1 && grade <= 4 ? LEVELS[1] : grade >= 5 && grade <= 9 ? LEVELS[2] : grade >= 10 && grade <= 11 ? LEVELS[3] : LEVELS.includes(input.level) ? input.level : null;
  return { picked: custom ? [...picked, OTHER] : picked, custom, level,
    goals: input.goal ? [GOALS.includes(input.goal) ? input.goal : OTHER_GOAL] : [],
    customGoal: GOALS.includes(input.goal) ? '' : input.goal.slice(0, 120),
    budget: [null, input.budgetMax ?? null], schedule: input.schedule.filter((s) => SCHEDULE.includes(s)), description: input.description };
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

/** Новая заявка: два шага. Репетиторы по этим предметам могут откликнуться. Один мастер для страницы и для окна в профиле. */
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
  const [[budgetMin, budgetMax], setBudget] = useState<[number | null, number | null]>(draft?.budget ?? [null, null]);
  const publishing = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const progress = useRef<HTMLOListElement>(null);
  const previousStep = useRef<number | null>(null);
  const submitError = useRef<HTMLDivElement>(null);
  const submitAction = useRef<HTMLDivElement>(null);
  const budgetErrorId = useId();
  const [schedule, setSchedule] = useState<string[]>(draft?.schedule ?? []);
  const [description, setDescription] = useState(draft?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation((input: Parameters<typeof api.createRequest>[0]) => api.createRequest(input));
  const hasOther = picked.includes(OTHER);
  const hasOtherGoal = goals.includes(OTHER_GOAL);
  const popular = POPULAR.filter((subject) => (SUBJECTS as readonly string[]).includes(subject));
  const standardSubjects = picked.filter((s) => s !== OTHER);
  const subjectOptions = allSubjects ? SUBJECTS : [...new Set([...popular, ...standardSubjects])];
  const goalText = [...goals.filter((g) => g !== OTHER_GOAL), ...(hasOtherGoal && customGoal.trim() ? [customGoal.trim()] : [])].join(', ');

  function firstStepErrors() {
    const found: Record<string, string> = {};
    if (!picked.length) found.subjects = 'Выберите хотя бы один предмет';
    else if (picked.filter((s) => s !== OTHER).length > 12) found.subjects = 'Выберите не более 12 предметов';
    if (hasOther && !custom.trim()) found.custom = 'Напишите, какой предмет нужен';
    else if (hasOther && textLength(custom) > 120) found.custom = 'Название предмета должно быть не длиннее 120 символов';
    if (!level) found.level = 'Укажите, кто будет заниматься';
    if (!goals.length) found.goal = 'Выберите хотя бы одну цель';
    if (hasOtherGoal && !customGoal.trim()) found.customGoal = 'Напишите свою цель';
    else if (textLength(goalText) > 200) found.customGoal = 'Общий текст целей должен быть не длиннее 200 символов';
    return found;
  }

  // Старый адрес шага 2 не должен пропускать проверку неполного черновика.
  const complete = Object.keys(firstStepErrors()).length === 0;
  const [urlStep, setUrlStep] = useStep(2, complete ? 2 : 1);
  const { search } = useLocation();
  useEffect(() => {
    if (!embedded && !complete && Number(new URLSearchParams(search).get('step')) >= 2) {
      setUrlStep(1, true);
    }
  }, [embedded, complete, search, setUrlStep]);
  const [modalStep, setModalStep] = useState(1);
  const step = embedded ? modalStep : urlStep;
  const setStep = embedded ? setModalStep : setUrlStep;

  // Сохраняем и новую заявку вошедшего ученика. Окно и черновик ИИ не заменяют её.
  // Шаг определяет адрес: восстановление данных не должно отменять кнопку «Назад».
  useEffect(() => {
    if (embedded || prefill || published) return;
    const key = user ? DRAFT_KEY : GUEST_DRAFT_KEY;
    if (!picked.length && !custom && !level && !goals.length && !customGoal &&
        budgetMin === null && budgetMax === null && !schedule.length && !description) {
      if (readDraft(user?.id, key)) dropDraft(key);
      return;
    }
    saveDraft({ picked, custom, level, goals, customGoal, budget: [budgetMin, budgetMax], schedule, description }, user?.id, key);
  }, [embedded, prefill, user, published, picked, custom, level, goals, customGoal, budgetMin, budgetMax, schedule, description]);

  // Не оставляем ошибку предыдущей попытки рядом с уже исправленными данными.
  const clear = (...keys: string[]) => {
    setErrors((current) => keys.some((key) => current[key]) ? Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))) : current);
    if (create.error) create.reset();
  };
  useEffect(() => {
    if (!create.error || create.pending || step !== 2) return;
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
  }, [create.error, create.pending, step]);

  // Только по попытке отправки: не уводим фокус при исправлении соседнего поля.
  const focusError = useRef(false);
  useEffect(() => {
    if (!focusError.current) return;
    focusError.current = false;
    const error = wrap.current?.querySelector('.trk-error');
    const group = error?.closest('.trk-field, .trk-form');
    const control = group?.querySelector<HTMLElement>('fieldset button[aria-pressed], input:not([type="range"]), textarea');
    control?.focus({ preventScroll: true });
    (control ?? error)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [errors]);

  const check = () => {
    const found: Record<string, string> = step === 1 ? firstStepErrors() : {};
    if (step === 2) {
      if (!schedule.length) found.schedule = 'Выберите хотя бы одно удобное время';
      if (!validPriceRange(budgetMin, budgetMax, BUDGET_LIMIT)) found.budget = 'Укажите суммы от 0 до 10 000 ₽. Нижняя граница не должна превышать верхнюю';
      if (!description.trim()) found.description = 'Опишите задачу';
      else if (textLength(description) > REQUEST_DESCRIPTION_LIMIT) found.description = `Сократите описание до ${REQUEST_DESCRIPTION_LIMIT} символов`;
    }
    focusError.current = Object.keys(found).length > 0;
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const next = async () => {
    if (publishing.current || !check()) return;
    if (step === 1) { setStep(2); return; }
    if (onSignIn) {
      saveDraft({ picked, custom, level, goals, customGoal, budget: [budgetMin, budgetMax], schedule, description });
      dropDraft(GUEST_DRAFT_KEY);
      onSignIn();
      return;
    }
    publishing.current = true;
    const created = await create.run({
      subjects: picked.filter((s) => s !== OTHER), customSubject: hasOther ? custom.trim() : '',
      goal: goalText, level: level ?? '', budgetMin, budgetMax, schedule, description: description.trim(),
    }).finally(() => { publishing.current = false; });
    if (created) {
      if (!embedded && !prefill) dropDraft();
      setPublished(created.id);
    }
  };


  // Возвращаемся к заголовку шагов, а не оставляем фокус на старом действии внизу.
  useEffect(() => {
    const changed = previousStep.current !== null && previousStep.current !== step;
    previousStep.current = step;
    if (!changed) return;
    (heading.current ?? progress.current)?.focus({ preventScroll: true });
    const dialog = wrap.current?.closest('dialog');
    if (dialog) dialog.scrollTo({ top: 0 });
    else {
      wrap.current?.closest('.trk-task-viewport main')?.scrollTo({ top: 0, behavior: 'instant' });
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [step]);

  return (
    <div ref={wrap} className={`trk-wizard p-request-wizard${embedded ? ' embedded' : ''}`}>
      {!embedded && <PageHeader center title={step === 1 ? 'Какая помощь нужна' : 'Расскажите подробнее'} titleRef={heading} back={onSignIn ? { to: '/', label: 'На главную' } : { to: '/me/requests', label: 'Мои заявки' }} />}
      <ol ref={progress} className="p-request-progress" data-step={step} tabIndex={embedded ? -1 : undefined} aria-label="Шаги заявки">
        {['Предмет и цель', 'Время и бюджет'].map((name, i) => <li key={name} aria-current={step === i + 1 ? 'step' : undefined}>
          <span aria-hidden="true">{i + 1}</span><b>{name}</b>
        </li>)}
      </ol>
      {prefill && <Note tone="plain" icon="check">Проверьте черновик помощника. Можно изменить любое поле. Заявка появится только после нажатия «Опубликовать».</Note>}
      <fieldset className={`trk-account trk-request-fields p-request-step p-request-step-${step}`} aria-label="Данные заявки" disabled={create.pending}>
        {step === 1 ? (
          <>
            <Card className="p-request-wide">
              <div className="trk-form">
                <div className="trk-card-head">
                  <CardTitle>Предметы</CardTitle>
                  <Button variant="line" size="s" className="p-request-subject-toggle" aria-expanded={allSubjects} onClick={() => setAllSubjects((v) => !v)}>{allSubjects ? 'Свернуть' : 'Все'}</Button>
                </div>
                {errors.subjects && <span role="alert" className="trk-error">{errors.subjects}</span>}
                <OptionChips multiple options={subjectOptions} value={standardSubjects} onChange={(v) => { setPicked(hasOther ? [...v, OTHER] : v); clear('subjects'); }} />
                <span className="muted sm">Можно выбрать до 12 предметов.</span>
                <div className="p-request-custom-subject">
                  <Button variant="line" size="s" className="p-request-custom-toggle" aria-pressed={hasOther} onClick={() => {
                    setPicked((current) => current.includes(OTHER) ? current.filter((subject) => subject !== OTHER) : [...current, OTHER]);
                    clear('subjects', 'custom');
                  }}>{OTHER}</Button>
                  {hasOther && <TextField label="Какой предмет" value={custom} onChange={(e) => { setCustom(e.target.value); clear('custom'); }} error={errors.custom} placeholder="Например, шахматы" hint="До 120 символов. Заявку со своим предметом увидят все репетиторы." />}
                </div>
              </div>
            </Card>
            <Card>
              <div className="trk-form">
                <CardTitle>Кто будет заниматься</CardTitle>
                {errors.level && <span role="alert" className="trk-error">{errors.level}</span>}
                <OptionChips options={LEVELS} value={level} onChange={(v) => { setLevel(v); clear('level'); }} />
              </div>
            </Card>
            <Card>
              <div className="trk-form">
                <CardTitle>Цель</CardTitle>
                <span className="muted sm">Можно выбрать несколько</span>
                {errors.goal && <span role="alert" className="trk-error">{errors.goal}</span>}
                <OptionChips multiple options={GOALS} value={goals} onChange={(v) => { setGoals(v); clear('goal'); }} />
                {hasOtherGoal && <TextField label="Своя цель" value={customGoal} onChange={(e) => { setCustomGoal(e.target.value); clear('customGoal', 'goal'); }} error={errors.customGoal} placeholder="Например, подготовка к олимпиаде" hint="До 200 символов вместе с остальными целями." />}
              </div>
            </Card>
          </>
        ) : (
          <>
            <Card>
              <div className="trk-form">
                <CardTitle>Удобное время</CardTitle>
                {errors.schedule && <span role="alert" className="trk-error">{errors.schedule}</span>}
                <OptionChips multiple options={SCHEDULE} value={schedule} onChange={(v) => { setSchedule(v); clear('schedule'); }} />
              </div>
            </Card>
            <Card>
              <div className="trk-form">
                <div className="p-request-field-title"><CardTitle>Бюджет за урок</CardTitle><span className="muted sm">Необязательно</span></div>
                <PriceRange min={budgetMin} max={budgetMax} limit={BUDGET_LIMIT} ceiling={BUDGET_LIMIT} label="Бюджет" errorId={errors.budget ? budgetErrorId : undefined} bounds={{ min: 0, max: BUDGET_LIMIT }} onChange={(lo, hi) => { setBudget([lo, hi]); clear('budget'); }} />
                <span className="muted sm">Правый край шкалы: {rub(BUDGET_LIMIT)} и больше.</span>
                {errors.budget && <span id={budgetErrorId} className="trk-error">{errors.budget}</span>}
              </div>
            </Card>
            <Card className="p-request-wide">
              <div className="trk-form">
                <CardTitle>Что нужно</CardTitle>
                <TextArea label="Описание задачи" rows={5} value={description} onChange={(e) => { setDescription(e.target.value); clear('description'); }} error={errors.description} hint="Тема, сроки, что не получается. Без телефонов и ссылок." />
                <span className="p-request-count muted sm">{textLength(description)} из {REQUEST_DESCRIPTION_LIMIT} символов</span>
              </div>
            </Card>
          </>
        )}
      </fieldset>
      {step === 2 && onSignIn && <Note tone="plain" icon="user">Чтобы опубликовать заявку, войдите или зарегистрируйтесь. Введённое сохранится.</Note>}
      {step === 2 && draft && !prefill && !onSignIn && !published && !create.pending && <Note tone="plain" icon="check">Черновик сохранён. Заявка ещё не опубликована.</Note>}
      {step === 2 && create.error && <div ref={submitError} tabIndex={-1} className="p-request-submit-error"><FormError error={create.error} /></div>}
      <output className={create.pending ? 'p-request-pending sm muted' : 'trk-sr'}>{create.pending ? 'Публикуем заявку…' : ''}</output>
      <div ref={submitAction} className="trk-actions trk-wizard-actions">
        {step === 2 && <Button className="p-request-back" variant="line" size="lg" disabled={create.pending} onClick={() => { create.reset(); setStep(1); }}>Назад</Button>}
        <Button size="lg" onClick={next} loading={create.pending}>{step === 1 ? 'Дальше' : onSignIn ? 'Войти и опубликовать' : create.pending ? 'Публикуем заявку…' : 'Опубликовать'}</Button>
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
  if (!user) return <PublicLayout><RequestWizard onDone={done} onSignIn={() => void navigate(`/login?next=${encodeURIComponent(pathname + '?step=2')}`)} /></PublicLayout>;
  return <AppLayout role="student"><RequestWizard key={user.id} onDone={done} assistantDraft={state?.assistantDraft} /></AppLayout>;
}
