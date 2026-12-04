import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { subjects as allSubjects } from '../../../entities/lesson';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { validPriceRange } from '../../ui/filters';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, CardTitle, FormError, OptionChips, PageHeader, PriceRange, TextArea, TextField, Icon, Modal, useToast } from '../../ui';

const OTHER = 'Другой предмет';
const SUBJECTS: string[] = allSubjects.filter((s) => s !== OTHER);
const LEVELS = ['Дошкольник', '1–4 класс', '5–9 класс', '10–11 класс', 'Студент', 'Взрослый'];
const GOALS = ['Подтянуть школьную программу', 'Подготовка к ОГЭ или ЕГЭ', 'Домашние задания', 'Разговорная практика', 'Работа и карьера', 'Другое'];
const SCHEDULE = ['Будни утром', 'Будни днём', 'Будни вечером', 'Выходные'];
const BUDGET_LIMIT = 10000; // правый край ползунка бюджета: «10 000 ₽ и больше»

/** Новая заявка: два шага. Репетиторы по этим предметам увидят заявку и откликнутся сами. Один мастер для страницы и для окна в профиле. */
export function RequestWizard({ onDone, embedded }: { onDone: (id: string) => void; embedded?: boolean }) {
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [custom, setCustom] = useState('');
  const [level, setLevel] = useState<string | null>(null);
  const [goals, setGoals] = useState<string[]>([]);
  const [customGoal, setCustomGoal] = useState('');
  const [allOpen, setAllOpen] = useState(false);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [[budgetMin, budgetMax], setBudget] = useState<[number | null, number | null]>([null, null]);
  const publishing = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [schedule, setSchedule] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation((input: Parameters<typeof api.createRequest>[0]) => api.createRequest(input));
  const hasOther = picked.includes(OTHER);

  const check = () => {
    const found: Record<string, string> = {};
    if (step === 1) {
      if (!picked.length) found.subjects = 'Выберите хотя бы один предмет';
      if (hasOther && !custom.trim()) found.custom = 'Напишите, какой предмет нужен';
      if (!level) found.level = 'Укажите, кто будет заниматься';
      if (!goals.length) found.goal = 'Выберите цель';
      if (goals.includes('Другое') && !customGoal.trim()) found.goal = 'Напишите свою цель';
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
    publishing.current = true;
    const created = await create.run({
      subjects: picked.filter((s) => s !== OTHER), customSubject: hasOther ? custom.trim() : '',
      goal: [...goals.filter((g) => g !== 'Другое'), ...(goals.includes('Другое') ? [customGoal.trim()] : [])].join('; '), level: level ?? '', budgetMin, budgetMax, schedule, description: description.trim(),
    }).finally(() => { publishing.current = false; });
    if (created) { toast('Заявка опубликована'); setDoneId(created.id); }
  };

  // при переходе между шагами список начинается сверху: и в окне, и на странице
  useEffect(() => {
    wrap.current?.closest('dialog')?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [step]);

  if (doneId) return <section className="request-success"><span><Icon name="tick" size={36} /></span><h1 className="trh-h1">Заявка опубликована</h1><p className="muted">Репетиторы увидят вашу задачу и смогут откликнуться.</p><Button onClick={() => onDone(doneId)}>К заявке</Button></section>;
  return (
    <div ref={wrap} className="trk-wizard">

      {!embedded && <PageHeader title={step === 1 ? 'Какая помощь нужна' : 'Расскажите подробнее'} back={{ to: '/me/requests', label: 'Мои заявки' }} />}
      <div className="trk-account request-fields">
        {step === 1 ? (
          <>
            <Card>
              <div className="trk-form">
                <div className="fr fb"><CardTitle>Предметы</CardTitle><button type="button" className="trh-fpage-text-action" onClick={() => setAllOpen(true)}>Все</button></div>
                <OptionChips multiple options={[...SUBJECTS.slice(0, 7), OTHER, ...picked.filter((s) => !SUBJECTS.slice(0, 7).includes(s) && s !== OTHER)]} value={picked} onChange={setPicked} />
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
                <OptionChips multiple options={GOALS} value={goals} onChange={setGoals} />
                {goals.includes('Другое') && <TextField label="Своя цель" value={customGoal} onChange={(e) => setCustomGoal(e.target.value)} maxLength={200} />}
                {errors.goal && <span className="trk-error">{errors.goal}</span>}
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
                <PriceRange min={budgetMin} max={budgetMax} limit={BUDGET_LIMIT} ceiling={BUDGET_LIMIT} bounds={{ min: 0, max: BUDGET_LIMIT }} label="Бюджет" onChange={(lo, hi) => setBudget([lo, hi])} />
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
      <Modal open={allOpen} onClose={() => setAllOpen(false)} title="Все предметы" footer={<Button onClick={() => setAllOpen(false)}>Готово</Button>}><OptionChips multiple options={[...SUBJECTS, OTHER]} value={picked} onChange={setPicked} /></Modal>
      <FormError error={create.error} />
      <div className="trk-actions trk-wizard-actions">
        {step === 2 && <Button variant="fill" size="lg" disabled={create.pending} onClick={() => setStep(1)}>Назад</Button>}
        <Button size="lg" onClick={next} loading={create.pending}>{step === 1 ? 'Дальше' : 'Опубликовать'}</Button>
      </div>
    </div>
  );
}

export default function NewRequestPage() {
  const navigate = useNavigate();
  return <AppLayout role="student"><RequestWizard onDone={(id) => void navigate(`/me/requests/${id}`, { replace: true })} /></AppLayout>;
}
