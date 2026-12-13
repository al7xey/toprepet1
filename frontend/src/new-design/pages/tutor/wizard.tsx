import './profile-editor.css';
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, studentPriceOf, TUTOR_HEADLINE_MAX_LENGTH } from '../../api';
import { useMutation, useQuery, type Query } from '../../api/hooks';
import { STUDY_TOPIC_LIMIT, studyApi, studyTopicKey, studyTopicsForSubjects, type TopicSummary } from '../../api/study';
import type { Achievement, TutorProfileDraft, WeekSchedule } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import { safeNext } from '../../lib/safeNext';
import { useStep } from '../../lib/use-step';
import { Button, Card, CardTitle, FilePick, FormError, IconButton, Note, OptionChips, PageHeader, QueryView, SelectField, Status, SubjectPicker, SuccessOverlay, Switch, TextArea, TextField, WeekEditor, WizardProgress, weekIsEmpty, weekProblem, useToast } from '../../ui';

const LEVELS = ['Дошкольники', '1–4 класс', '5–9 класс', '10–11 класс', 'Взрослые'];
const EXPERIENCE = ['Меньше года', '1–3 года', '3–5 лет', '5–10 лет', 'Больше 10 лет'];
const STEPS = ['О себе', 'Что и как вы преподаёте', 'Сколько стоят занятия', 'Когда вы свободны', 'Документы и публикация'];
const DOC_STATUS = { uploaded: 'Загружен', checking: 'Проверяем', approved: 'Проверен', rejected: 'Отклонён' } as const;

/** Мастер анкеты репетитора: пять шагов, черновик сохраняется на каждом шаге. */
export default function WizardPage() {
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const week = useQuery('my-week', () => api.getWeek());
  return (
    <AppLayout role="tutor" narrow>
      <QueryView query={profile}>
        {(p) => (
          <QueryView query={week}>
            {(w) => <Wizard initial={p} initialWeek={w} />}
          </QueryView>
        )}
      </QueryView>
    </AppLayout>
  );
}

// Браузер считает поле видимым даже под закреплённой панелью на маленьком экране.
function revealFocusedInput({ currentTarget, target }: FocusEvent<HTMLDivElement>) {
  if (!target.matches('input:not(.trk-sr), textarea, select')) return;
  const dock = currentTarget.closest('.trk-app')?.querySelector('.trk-tabbar')?.getBoundingClientRect();
  if (dock?.height && target.getBoundingClientRect().bottom > dock.top) {
    (target.closest('.trk-field') ?? target).scrollIntoView({ block: 'center', behavior: 'instant' });
  }
}

function Wizard({ initial, initialWeek }: { initial: TutorProfileDraft; initialWeek: WeekSchedule }) {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = safeNext((location.state as { from?: string } | null)?.from, '/tutor/profile');
  const [step, setStep] = useStep(STEPS.length);
  const form = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const pendingError = useRef('');
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    title.current?.focus({ preventScroll: true });
  }, [step]);
  const [draft, setDraft] = useState(initial);
  // Черновик цены не должен уйти при сохранении другого шага после «Назад».
  // null означает явное выключение знакомства, а пустая строка — замену числа.
  const [priceInput, setPriceInput] = useState(String(initial.price || ''));
  const [introInput, setIntroInput] = useState<string | null>(initial.introMinutes ? String(initial.introMinutes) : null);
  const price = Number(priceInput);
  const introMinutes = Number(introInput);
  const [savedTopicKeys, setSavedTopicKeys] = useState(initial.studyTopicKeys);
  const topics = useQuery(step === 2 ? 'tutor-study-topics' : null, () => studyApi.list());
  const [week, setWeek] = useState(initialWeek);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    const field = pendingError.current;
    if (!field) return;
    pendingError.current = '';
    const target = form.current?.querySelector<HTMLElement>(
      field === 'week' && weekIsEmpty(week) ? '.trk-week button'
        : field === 'subjects' || field === 'levels' ? `[data-group="${field}"] button`
        : '[aria-invalid="true"]',
    );
    target?.focus({ preventScroll: true });
    (target?.closest('.trk-field') ?? target)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [errors, week]);
  const clearError = (key: string) => {
    setErrors((current) => current[key] ? { ...current, [key]: '' } : current);
  };
  const changeIntro = (value: string | null) => {
    setIntroInput(value);
    clearError('introMinutes');
  };
  // ошибка поля исчезает, как только его начали исправлять
  const patch = (value: Partial<TutorProfileDraft>) => {
    setDraft((d) => ({ ...d, ...value }));
    setErrors((current) => (Object.keys(value).some((key) => current[key]) ? Object.fromEntries(Object.entries(current).filter(([key]) => !(key in value))) : current));
  };
  const saveProfile = useMutation((value: Partial<TutorProfileDraft>) => api.saveMyProfile(value));
  const saveWeek = useMutation((value: WeekSchedule) => api.saveWeek(value));
  const publish = useMutation(() => api.submitMyProfile());
  const photo = useMutation((file: File) => api.uploadPhoto(file));
  const busy = saveProfile.pending || saveWeek.pending;

  const validate = (): Record<string, string> => {
    const found: Record<string, string> = {};
    if (step === 1) {
      if (draft.name.trim().length < 2) found.name = 'Введите имя';
      if (!draft.headline.trim()) found.headline = 'Напишите, чем вы занимаетесь';
      if (draft.about.trim().length < 40) found.about = 'Расскажите о себе подробнее: не меньше 40 символов';
    }
    if (step === 2) {
      if (!draft.subjects.length) found.subjects = 'Выберите хотя бы один предмет';
      if (!draft.levels.length) found.levels = 'Выберите, с кем работаете';
      if (!draft.experience) found.experience = 'Укажите опыт';
    }
    if (step === 3) {
      if (!Number.isInteger(price) || price < 300 || price > 15000) found.price = 'Цена от 300 до 15 000 ₽ за урок';
      if (introInput !== null && (!Number.isInteger(introMinutes) || introMinutes < 5 || introMinutes > 60)) found.introMinutes = 'От 5 до 60 минут';
    }
    if (step === 4) {
      const problem = weekProblem(week);
      if (problem) found.week = problem;
      else if (weekIsEmpty(week)) found.week = 'Откройте хотя бы одно время, иначе записаться будет нельзя';
    }
    return found;
  };

  const next = async () => {
    const found = validate();
    setErrors(found);
    pendingError.current = Object.keys(found)[0] ?? '';
    if (pendingError.current) return;
    // «Назад» оставляет незавершённые правки в форме. На сервер отправляем
    // только поля проверенного шага, иначе можно стереть предметы вместе с темами.
    if (step === 1) {
      const { name, headline, about, photo } = draft;
      if (!(await saveProfile.run({ name, headline, about, photo }))) return;
    } else if (step === 2) {
      const { subjects, levels, experience, approach, education, studyTopicKeys } = draft;
      const profile = { subjects, levels, experience, approach, education };
      const saved = await saveProfile.run(studyTopicKeys === savedTopicKeys
        ? profile
        : {
            ...profile,
            studyTopicKeys: studyTopicsForSubjects(topics.data ?? [], subjects)
              .map(studyTopicKey)
              .filter((key) => studyTopicKeys?.includes(key)),
          });
      if (!saved) return;
      // После смены предметов сервер может убрать неподходящие темы.
      setSavedTopicKeys(saved.studyTopicKeys);
      setDraft((current) => current.studyTopicKeys === studyTopicKeys
        ? { ...current, studyTopicKeys: saved.studyTopicKeys }
        : current);
    } else if (step === 3) {
      const saved = await saveProfile.run({ price, introMinutes });
      if (!saved) return;
      setDraft((current) => ({ ...current, price: saved.price, introMinutes: saved.introMinutes }));
    } else if (step === 4 && !(await saveWeek.run(week))) return;
    setStep(step + 1);
  };

  const [finished, setFinished] = useState<string | null>(null);
  const submit = async () => {
    const done = await publish.run();
    if (done) setFinished(done.status === 'review' ? 'Анкета отправлена на проверку' : 'Анкета сохранена');
  };

  return (
    <>
      {finished && <SuccessOverlay title={finished} onDone={() => { void navigate('/tutor/profile', { replace: true }); }} />}
      <div className="trk-editor-heading">
        <WizardProgress step={step} total={STEPS.length} label={`Шаг ${step} из ${STEPS.length}`} />
        <PageHeader titleRef={title} title={STEPS[step - 1]} back={{ to: returnTo, label: "Выйти из редактирования" }} />
      </div>
      <Card className="trk-editor-panel">
        <div data-step={step} ref={form} className="trk-form" onFocusCapture={revealFocusedInput}>
          {step === 1 && (
            <>
              <div className="trk-editor-intro">
                <div className="trk-editor-photo">
                  <div className="trk-photo-wrap">
                    <div className="trk-photo-big">
                      {draft.photo ? <img src={draft.photo} alt={`Фото: ${draft.name || 'вы'}`} /> : <div className="trk-photo-empty">Фото не загружено</div>}
                    </div>
                    <FilePick round={draft.photo ? 'edit' : 'add'} icon={draft.photo ? 'edit' : 'plus'} accept="image/*" loading={photo.pending} onPick={async (file) => { const done = await photo.run(file); if (done) patch({ photo: done.url }); }}>{draft.photo ? 'Заменить фото' : 'Загрузить фото'}</FilePick>
                  </div>
                  <span className="muted sm">Выберите портрет на спокойном фоне.</span>
                  <FormError error={photo.error} />
                </div>
                <div className="trk-editor-details">
                  <TextField label="Имя" value={draft.name} onChange={(e) => patch({ name: e.target.value })} error={errors.name} autoComplete="given-name" />
                  <TextArea id="profile-headline" aria-describedby={errors.headline ? "profile-headline-err" : "profile-headline-hint"} rows={2} label="Коротко о вас" value={draft.headline} onChange={(e) => patch({ headline: e.target.value.replace(/[\r\n]+/g, ' ') })} error={errors.headline} placeholder="Готовлю к ОГЭ" hint={`Для каталога, до ${TUTOR_HEADLINE_MAX_LENGTH} символов`} maxLength={TUTOR_HEADLINE_MAX_LENGTH} />
                  <TextArea id="profile-about" aria-describedby={errors.about ? "profile-about-err" : "profile-about-hint"} label="О себе" value={draft.about} onChange={(e) => patch({ about: e.target.value })} error={errors.about} rows={5} hint="Чем вы поможете ученику? От 40 символов." />
                </div>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              {errors.subjects && <span role="alert" className="trk-error">{errors.subjects}</span>}
              <div data-group="subjects"><SubjectPicker value={draft.subjects} onChange={(v) => patch({ subjects: v })} /></div>
              <StudyTopicPicker topics={topics} subjects={draft.subjects} value={draft.studyTopicKeys} onChange={(v) => patch({ studyTopicKeys: v })} />
              <div data-group="levels"><OptionChips multiple options={LEVELS} value={draft.levels} onChange={(v) => patch({ levels: v })} label="С кем работаете" /></div>
              {errors.levels && <span role="alert" className="trk-error">{errors.levels}</span>}
              <SelectField aria-invalid={errors.experience ? true : undefined} label="Опыт преподавания" value={draft.experience} onChange={(e) => patch({ experience: e.target.value })} options={[{ value: '', label: 'Выберите' }, ...EXPERIENCE]} error={errors.experience} />
              <TextArea label="Подход к занятиям" value={draft.approach} onChange={(e) => patch({ approach: e.target.value })} rows={4} hint="Необязательно" />
              <Education value={draft.education} onChange={(education) => patch({ education })} />
            </>
          )}
          {step === 3 && (
            <>
              <TextField label="Цена за урок, ₽" type="number" inputMode="numeric" min={300} max={15000} step={50} value={priceInput} onChange={(e) => { setPriceInput(e.target.value); clearError('price'); }} error={errors.price} hint={price > 0 ? `Ученики увидят ${rub(studentPriceOf(price))}. Вы получите ${rub(price)} за каждый урок целиком` : 'Урок длится 60 минут'} />
              <Switch checked={introInput !== null} onChange={(on) => changeIntro(on ? '20' : null)} title="Бесплатное знакомство" text="Один раз для каждого ученика." />
              {introInput !== null && <TextField label="Длительность знакомства, минут" type="number" inputMode="numeric" min={5} max={60} step={5} value={introInput} onChange={(e) => changeIntro(e.target.value)} error={errors.introMinutes} hint="От 5 до 60 минут" />}
            </>
          )}
          {step === 4 && (
            <>
              <p className="cap">Выберите часы для записи. Время московское, шаг один час.</p>
              {errors.week && weekIsEmpty(week) && <span role="alert" className="trk-error">{errors.week}</span>}
              <WeekEditor value={week} showError={Boolean(errors.week)} onChange={(value) => { setWeek(value); clearError('week'); }} />
            </>
          )}
          {step === 5 && <Finish draft={draft} week={week} />}
          <FormError error={saveProfile.error ?? saveWeek.error ?? publish.error} />
          <div className="trk-actions">
            {step > 1 && <Button variant="fill" onClick={() => setStep(step - 1)}>Назад</Button>}
            {step < STEPS.length
              ? <Button onClick={next} loading={busy}>Дальше</Button>
              : <Button onClick={submit} loading={publish.pending} icon="check">{draft.status === 'hidden' || draft.status === 'review' ? 'Отправить на проверку' : 'Опубликовать анкету'}</Button>}
          </div>
        </div>
      </Card>
    </>
  );
}

function StudyTopicPicker({ topics, subjects, value, onChange }: { topics: Query<TopicSummary[]>; subjects: string[]; value?: string[]; onChange: (v: string[]) => void }) {
  if (!subjects.length) return null;
  if (topics.error) return (
    <Note tone="info" action={<Button size="s" onClick={topics.reload}>Повторить</Button>}>
      Не удалось загрузить список тем. Остальные поля можно сохранить.
    </Note>
  );
  const available = studyTopicsForSubjects(topics.data ?? [], subjects);
  if (!available.length) return null;
  const options = available.map((topic) => ({
    value: studyTopicKey(topic),
    label: topic.title,
    hint: subjects.length > 1 ? topic.subject : undefined,
  }));
  const selected = options.filter((option) => value?.includes(option.value)).map((option) => option.value);
  const atLimit = selected.length >= STUDY_TOPIC_LIMIT;
  return (
    <div className="g12">
      <OptionChips
        multiple
        options={atLimit ? options.filter((option) => selected.includes(option.value)) : options}
        value={selected}
        onChange={onChange}
        label="Темы, с которыми вы помогаете"
      />
      <span className="muted sm">
        {atLimit
          ? `Выбрано максимум: ${STUDY_TOPIC_LIMIT} тем. Снимите отметку, чтобы выбрать другую.`
          : 'Необязательно. По выбранным темам ваша анкета может появиться рядом с разборами.'}
      </span>
    </div>
  );
}

function Education({ value, onChange }: { value: Achievement[]; onChange: (v: Achievement[]) => void }) {
  const set = (i: number, part: Partial<Achievement>) => onChange(value.map((x, j) => (j === i ? { ...x, ...part } : x)));
  return (
    <div className="g12">
      <CardTitle>Образование и достижения</CardTitle>
      {value.map((a, i) => (
        <div className="trk-edu" key={i}>
          <TextField label="Название" value={a.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Бакалавр, МГУ, 2022" />
          <TextField label="Пояснение" value={a.text} onChange={(e) => set(i, { text: e.target.value })} />
          <IconButton icon="trash" label="Удалить достижение" onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      {value.length < 5 && <IconButton icon="plus" label="Добавить достижение" onClick={() => onChange([...value, { title: '', text: '' }])} className="trk-addbtn" />}
    </div>
  );
}

/** Последний шаг: документы и сводка перед публикацией. */
function Finish({ draft, week }: { draft: TutorProfileDraft; week: WeekSchedule }) {
  const toast = useToast();
  const docs = useQuery('my-documents', () => api.listDocuments());
  const upload = useMutation((file: File) => api.uploadDocument(file.name.replace(/\.[^.]+$/, ''), file));
  // фото и подробное описание сервер не требует, поэтому не называем их обязательными
  const checks: [string, boolean, string?][] = [
    ['Фото и описание', Boolean(draft.photo) && draft.about.trim().length >= 40, 'Лучше добавить'],
    ['Предметы и опыт', draft.subjects.length > 0 && Boolean(draft.experience)],
    ['Цена', draft.price > 0],
    ['Время для записи', !weekIsEmpty(week)],
  ];
  return (
    <>
      <section className="trk-docs">
        <CardTitle>Документы</CardTitle>
        <p className="muted">Диплом или сертификат необязательны. После проверки в анкете появится отметка «Документы проверены».</p>
        {(docs.data ?? []).length > 0 && (
          <ul className="trk-docrows">
            {(docs.data ?? []).map((d) => <li key={d.id}><span>{d.title}</span><Status tone={d.status === 'approved' ? 'ok' : d.status === 'rejected' ? 'bad' : 'wait'}>{DOC_STATUS[d.status]}</Status></li>)}
          </ul>
        )}
        <FormError error={upload.error} />
        <div className="trk-docs-upload">
          <FilePick accept="image/*,application/pdf" loading={upload.pending} onPick={async (file) => { if (await upload.run(file)) { toast('Документ загружен, мы его проверим'); docs.reload(); } }}>Загрузить документ</FilePick>
        </div>
      </section>
      <section className="trk-docs">
        <CardTitle>Перед публикацией</CardTitle>
        <ul className="trk-todo">
          {checks.map(([label, ok, soft]) => <li key={label}><span className={ok ? 'trk-dot' : 'trk-dot off'} aria-hidden="true" /><span>{label}</span><small className="muted">{ok ? 'Заполнено' : soft ?? 'Нужно заполнить'}</small></li>)}
        </ul>
      </section>
    </>
  );
}
