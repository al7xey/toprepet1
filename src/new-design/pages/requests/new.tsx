import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { subjects as allSubjects } from '../../../entities/lesson';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { validPriceRange } from '../../ui/filters';
import { AppLayout, PublicLayout } from '../../layout/layouts';
import { useSession } from '../../api/session';
import { Button, Card, CardTitle, FormError, Icon, Note, OptionChips, PageHeader, PriceRange, TextArea, TextField } from '../../ui';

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
interface Draft { picked: string[]; custom: string; level: string | null; goals: string[]; customGoal: string; budget: [number | null, number | null]; schedule: string[]; description: string }
const readDraft = (): Draft | null => {
  try { const raw = sessionStorage.getItem(DRAFT_KEY); return raw ? JSON.parse(raw) as Draft : null; } catch { return null; }
};
const saveDraft = (draft: Draft) => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* хранилище недоступно */ } };
const dropDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* хранилище недоступно */ } };

/** Новая заявка: два шага. Репетиторы по этим предметам увидят заявку и откликнутся сами. Один мастер для страницы и для окна в профиле. */
export function RequestWizard({ onDone, embedded, onSignIn }: { onDone: (id: string) => void; embedded?: boolean; onSignIn?: () => void }) {
  // гость заполняет заявку сразу, а вход просим только перед публикацией: введённое ждёт в sessionStorage
  const [draft] = useState(() => (embedded ? null : readDraft()));
  const [step, setStep] = useState(draft ? 2 : 1);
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
  const [schedule, setSchedule] = useState<string[]>(draft?.schedule ?? []);
  const [description, setDescription] = useState(draft?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation((input: Parameters<typeof api.createRequest>[0]) => api.createRequest(input));
  const hasOther = picked.includes(OTHER);
  const hasOtherGoal = goals.includes(OTHER_GOAL);
  const popular = POPULAR.filter((subject) => (SUBJECTS as readonly string[]).includes(subject));
  const subjectOptions = allSubjects ? [...SUBJECTS, OTHER] : [...new Set([...popular, ...picked.filter((s) => s !== OTHER)]), OTHER];
  const goalText = [...goals.filter((g) => g !== OTHER_GOAL), ...(hasOtherGoal && customGoal.trim() ? [customGoal.trim()] : [])].join(', ');

  // ошибка поля уходит, как только его начали исправлять
  const clear = (...keys: string[]) => setErrors((current) => (keys.some((key) => current[key]) ? Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))) : current));
  useEffect(() => clear('subjects'), [picked]);
  useEffect(() => clear('custom'), [custom]);
  useEffect(() => clear('level'), [level]);
  useEffect(() => clear('goal'), [goals]);
  useEffect(() => clear('customGoal'), [customGoal]);
  useEffect(() => clear('schedule'), [schedule]);
  useEffect(() => clear('budget'), [budgetMin, budgetMax]);
  useEffect(() => clear('description'), [description]);

  const check = () => {
    const found: Record<string, string> = {};
    if (step === 1) {
      if (!picked.length) found.subjects = 'Выберите хотя бы один предмет';
      if (hasOther && !custom.trim()) found.custom = 'Напишите, какой предмет нужен';
      if (!level) found.level = 'Укажите, кто будет заниматься';
      if (!goals.length) found.goal = 'Выберите хотя бы одну цель';
      if (hasOtherGoal && !customGoal.trim()) found.customGoal = 'Напишите свою цель';
    } else {
      if (!schedule.length) found.schedule = 'Выберите хотя бы одно удобное время';
      if (!validPriceRange(budgetMin, budgetMax, BUDGET_LIMIT)) found.budget = 'Укажите суммы от 0 до 10 000 ₽. Нижняя граница не должна превышать верхнюю';
      if (!description.trim()) found.description = 'Опишите задачу';
    }
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const next = async () => {
    if (publishing.current || !check()) return;
    if (step === 1) { setStep(2); return; }
    if (onSignIn) {
      saveDraft({ picked, custom, level, goals, customGoal, budget: [budgetMin, budgetMax], schedule, description });
      onSignIn();
      return;
    }
    publishing.current = true;
    const created = await create.run({
      subjects: picked.filter((s) => s !== OTHER), customSubject: hasOther ? custom.trim() : '',
      goal: goalText, level: level ?? '', budgetMin, budgetMax, schedule, description: description.trim(),
    }).finally(() => { publishing.current = false; });
    if (created) { dropDraft(); setPublished(created.id); }
  };

  // Зелёная галочка по центру, затем переход к заявке.
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; });
  useEffect(() => {
    if (!published) return;
    const timer = window.setTimeout(() => doneRef.current(published), 1500);
    return () => window.clearTimeout(timer);
  }, [published]);

  // при переходе между шагами список начинается сверху: и в окне, и на странице
  useEffect(() => {
    wrap.current?.closest('dialog')?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [step]);

  return (
    <div ref={wrap} className="trk-wizard">
      {!embedded && <PageHeader title={step === 1 ? 'Какая помощь нужна' : 'Расскажите подробнее'} back={{ to: '/me/requests', label: 'Мои заявки' }} />}
      <div className="trk-account trk-account-single">
        {step === 1 ? (
          <>
            <Card>
              <div className="trk-form">
                <div className="trk-card-head">
                  <CardTitle>{allSubjects ? 'Все предметы' : 'Популярные предметы'}</CardTitle>
                  <button type="button" className="trh-fpage-text-action" aria-expanded={allSubjects} onClick={() => setAllSubjects((v) => !v)}>{allSubjects ? 'Свернуть' : 'Все'}</button>
                </div>
                <OptionChips multiple options={subjectOptions} value={picked} onChange={setPicked} />
                {errors.subjects && <span className="trk-error">{errors.subjects}</span>}
                {hasOther && <TextField label="Какой предмет" value={custom} onChange={(e) => setCustom(e.target.value)} error={errors.custom} placeholder="Например, шахматы" maxLength={120} hint="Заявку со своим предметом увидят все репетиторы" />}
              </div>
            </Card>
            <Card>
              <div className="trk-form">
                <CardTitle>Кто будет заниматься</CardTitle>
                <OptionChips options={LEVELS} value={level} onChange={setLevel} />
                {errors.level && <span className="trk-error">{errors.level}</span>}
              </div>
            </Card>
            <Card>
              <div className="trk-form">
                <CardTitle>Цель</CardTitle>
                <span className="muted sm">Можно выбрать несколько</span>
                <OptionChips multiple options={GOALS} value={goals} onChange={setGoals} />
                {errors.goal && <span className="trk-error">{errors.goal}</span>}
                {hasOtherGoal && <TextField label="Своя цель" value={customGoal} onChange={(e) => setCustomGoal(e.target.value)} error={errors.customGoal} placeholder="Например, подготовка к олимпиаде" maxLength={120} />}
              </div>
            </Card>
          </>
        ) : (
          <>
            <Card>
              <div className="trk-form">
                <CardTitle>Удобное время</CardTitle>
                <OptionChips multiple options={SCHEDULE} value={schedule} onChange={setSchedule} />
                {errors.schedule && <span className="trk-error">{errors.schedule}</span>}
              </div>
            </Card>
            <Card>
              <div className="trk-form">
                <CardTitle>Бюджет за урок</CardTitle>
                <PriceRange min={budgetMin} max={budgetMax} limit={BUDGET_LIMIT} ceiling={BUDGET_LIMIT} label="Бюджет" bounds={{ min: 0, max: BUDGET_LIMIT }} onChange={(lo, hi) => setBudget([lo, hi])} />
                {errors.budget && <output className="trk-error">{errors.budget}</output>}
              </div>
            </Card>
            <div className="trk-account-wide">
              <Card>
                <div className="trk-form">
                  <CardTitle>Что нужно</CardTitle>
                  <TextArea label="Описание задачи" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} error={errors.description} hint="Тема, сроки, что не получается. Телефоны и ссылки писать нельзя." />
                </div>
              </Card>
            </div>
          </>
        )}
      </div>
      {step === 2 && onSignIn && <Note tone="plain" icon="user">Чтобы опубликовать заявку, войдите или зарегистрируйтесь. Введённое сохранится.</Note>}
      {step === 2 && draft && !onSignIn && <Note tone="plain" icon="check">Заявка сохранена. Проверьте её и нажмите «Опубликовать».</Note>}
      <FormError error={create.error} />
      <div className="trk-actions trk-wizard-actions">
        {step === 2 && <Button variant="fill" size="lg" disabled={create.pending} onClick={() => setStep(1)}>Назад</Button>}
        <Button size="lg" onClick={next} loading={create.pending}>{step === 1 ? 'Дальше' : onSignIn ? 'Войти и опубликовать' : 'Опубликовать'}</Button>
      </div>
      {published && (
        <output className="trk-success" aria-live="polite">
          <div className="trk-success-card">
            <span className="trk-success-ring" aria-hidden="true"><Icon name="check" /></span>
            <b>Заявка опубликована</b>
            <span className="muted">Репетиторы скоро откликнутся</span>
          </div>
        </output>
      )}
    </div>
  );
}

export default function NewRequestPage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const { pathname } = useLocation();
  const done = (id: string) => void navigate(`/me/requests/${id}`, { replace: true });
  if (!user) return <PublicLayout><RequestWizard onDone={done} onSignIn={() => void navigate(`/login?next=${encodeURIComponent(pathname)}`)} /></PublicLayout>;
  return <AppLayout role="student"><RequestWizard onDone={done} /></AppLayout>;
}
