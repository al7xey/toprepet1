import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AuthLayout } from '../../layout/layouts';
import { safeNext } from '../../lib/safeNext';
import { useStep } from '../../lib/use-step';
import { Button, Tabs, OptionChips, SubjectPicker, PageHeader, WizardProgress } from '../../ui';
import { AuthCard, AuthSubmissionError } from './shared';

const FOR_WHOM = ['Для себя', 'Для ребёнка'] as const;
const GOALS = ['Подтянуть школьную программу', 'Подготовиться к экзамену', 'Разговорная практика', 'Работа и карьера', 'Другое'];

/** Онбординг ученика: три коротких вопроса; ответы не включают фильтры каталога автоматически. Ответы необязательны. */
export default function OnboardingPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user: student, setUser } = useSession();
  const [step, setStep] = useStep(3);
  const { key } = useLocation();
  // Ответ на «Готово» относится только к тому переходу и цели, с которыми его отправили.
  const visit = useRef(0);
  useLayoutEffect(() => () => { visit.current++; }, [key, student?.id]);
  const title = useRef<HTMLHeadingElement>(null);
  // Устанавливаем фокус шага до того, как его новые поля станут доступны.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    title.current?.focus({ preventScroll: true });
  }, [step]);
  const [forWhom, setForWhom] = useState<(typeof FOR_WHOM)[number] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [goal, setGoal] = useState<string | null>(null);
  const latestGoal = useRef(goal);
  useLayoutEffect(() => { latestGoal.current = goal; }, [goal]);
  const [remind, setRemind] = useState(false);
  const submittedFrom = useRef<Element | null>(null);
  const save = useMutation(async (input: { forWhom: string; subjects: string[]; goal: string }) => {
    try { return await api.completeOnboarding(input); }
    catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('Не удалось завершить настройку. Проверьте соединение и попробуйте ещё раз.', 0);
    }
  });

  const finish = async () => {
    const startedOn = visit.current;
    // Адрес уже меняется, пока React ещё загружает страницу кабинета.
    const address = window.location.href;
    setRemind(false);
    submittedFrom.current = document.activeElement;
    const user = await save.run({ forWhom: forWhom ?? '', subjects: picked, goal: goal ?? '' });
    if (startedOn !== visit.current || address !== window.location.href) {
      save.reset();
      return;
    }
    if (!user || user.id !== student?.id) return;
    if (latestGoal.current !== goal) {
      setRemind(true);
      return;
    }
    setUser(user);
    const fallback = '/teachers';
    const next = safeNext(params.get('next'), fallback);
    void navigate(next.startsWith('/onboarding') ? fallback : next, { replace: true });
  };

  const titles = ['Для кого занятия?', 'Какие предметы нужны?', 'Какая цель?'];
  const next = () => (step < 3 ? setStep(step + 1) : finish());

  return (
    <AuthLayout>
      <PageHeader titleRef={title} title={titles[step - 1]} lead={step === 2 ? 'Можно выбрать до 12 предметов или пропустить этот шаг.' : 'Можно ничего не выбирать.'} />
      <AuthCard>
        <div className="trk-onboarding-progress"><WizardProgress step={step} total={3} label={`Шаг ${step} из 3`} /></div>
        <div className="trk-form trk-onboarding-form">
          {step === 1 && <Tabs wide value={forWhom ?? ""} onChange={(value) => setForWhom(value as (typeof FOR_WHOM)[number])} items={FOR_WHOM.map((v) => ({ value: v, label: v, icon: v === 'Для себя' ? 'user' : 'school' }))} />}
          {step === 2 && <>
            {!picked.length && <Button variant="line" size="s" className="p-auth-onboarding-skip" onClick={() => setStep(3)}>Пропустить выбор предметов</Button>}
            <SubjectPicker value={picked} onChange={setPicked} />
          </>}
          {step === 3 && <OptionChips options={GOALS} value={goal} onChange={setGoal} label="Цель" />}
          {step === 3 && remind && <output className="muted">Чтобы сохранить новую цель, нажмите «Готово» ещё раз.</output>}
          {step === 3 && <AuthSubmissionError error={save.error} submittedFrom={submittedFrom} />}
          <div className="trk-actions trk-wizard-actions">
            {step > 1 && <Button variant="fill" onClick={() => setStep(step - 1)}>Назад</Button>}
            <Button className="trk-contact-action" onClick={next} loading={save.pending && step === 3}>{step < 3 ? 'Дальше' : 'Готово'}</Button>
          </div>
        </div>
      </AuthCard>
    </AuthLayout>
  );
}
