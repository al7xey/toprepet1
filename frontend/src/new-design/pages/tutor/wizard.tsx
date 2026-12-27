import {staticDraftNotice} from '../../api/demo-publication';
import { TUTOR_DOCUMENT_ACCEPT, TUTOR_DOCUMENT_FORMAT, TUTOR_DOCUMENT_VISIBILITY } from '../../lib/tutor-document-upload';
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, studentPriceOf, TUTOR_HEADLINE_MAX_LENGTH } from '../../api';
import { useMutation, useQuery, type Query } from '../../api/hooks';
import { STUDY_TOPIC_LIMIT, studyApi, studyTopicKey, studyTopicsForSubjects, type TopicSummary } from '../../api/study';
import type { Achievement, TutorProfileDraft, WeekSchedule } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import { attachmentUnavailable, ownerDocumentStatus } from '../../lib/document-status';
import { textLength } from '../../lib/request-limits';
import { safeNext } from '../../lib/safeNext';
import { useStep } from '../../lib/use-step';
import { Button, Card, CardTitle, ConfirmDialog, FilePick, FormError, IconButton, Note, OptionChips, PageHeader, QueryView, SelectField, Status, SubjectPicker, SuccessOverlay, Switch, TextArea, TextField, WeekEditor, WizardProgress, weekIsEmpty, weekProblem, useToast } from '../../ui';

import { PreviewContactCheck } from './preview-contact-check';
import './wizard.css';

type SaveKind = 'profile' | 'week' | 'publish';

async function saveWizardStep<T>(request: () => Promise<T>, action: string): Promise<T> {
  try { return await request(); }
  catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(`Не удалось ${action}. Проверьте соединение и попробуйте ещё раз.`, 0);
  }
}

const LEVELS = ['Дошкольники', '1–4 класс', '5–9 класс', '10–11 класс', 'Взрослые'];
const EXPERIENCE = ['Меньше года', '1–3 года', '3–5 лет', '5–10 лет', 'Больше 10 лет'];
const STEPS = ['О себе', 'Что и как вы преподаёте', 'Сколько стоят занятия', 'Когда вы свободны', 'Документы и публикация'];

// Как в ProfilePatchIn: без внешних пробелов, по кодовым точкам Unicode.
// Не обрезаем вставленный текст: репетитор сам решает, что сократить.
function lengthError(value: string, limit: number, min = 0, tooShort = '') {
  const size = textLength(value);
  if (size < min) return tooShort;
  return size > limit ? `Не больше ${limit} символов` : '';
}

function achievementErrors(item: Achievement) {
  return { title: lengthError(item.title, 200), text: lengthError(item.text, 1000) };
}

/** Мастер анкеты репетитора: пять шагов, черновик сохраняется на каждом шаге. */
export default function WizardPage() {
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const week = useQuery('my-week', () => api.getWeek());
  return (
    <AppLayout role="tutor" narrow>
      <QueryView query={profile}>
        {(p) => <Wizard initial={p} weekQuery={week} />}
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

function Wizard({ initial, weekQuery }: { initial: TutorProfileDraft; weekQuery: Query<WeekSchedule> }) {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = safeNext((location.state as { from?: string } | null)?.from, '/tutor/profile');
  const [step, setStep] = useStep(STEPS.length);
  const toast = useToast();
  // Поздний ответ не должен отменять «Назад» или уводить с ещё не сохранённой правки.
  const currentRoute = useRef<string | null>(location.key);
  const revision = useRef(0);
  const [dirtySteps,setDirtySteps]=useState<Set<number>>(()=>new Set());
  const [confirmExit,setConfirmExit]=useState(false);
  const markDirty=()=>{revision.current++;setDirtySteps(previous=>new Set(previous).add(step));};
  const clearDirty=(savedStep:number)=>setDirtySteps(previous=>{const next=new Set(previous);next.delete(savedStep);return next;});
  useLayoutEffect(() => {
    currentRoute.current = location.key;
    return () => { currentRoute.current = null; };
  }, [location.key]);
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
  const validPrice = Number.isInteger(price) && price >= 300 && price <= 15000;
  const priceRange = 'Цена от 300 до 15 000 ₽ за урок';
  const [savedTopicKeys, setSavedTopicKeys] = useState(initial.studyTopicKeys);
  const topics = useQuery(step === 2 ? 'tutor-study-topics' : null, () => studyApi.list());
  // Schedule is independent of the first three steps. Only a loaded value
  // can be saved; an unavailable optional schedule must never become empty.
  const [weekDraft, setWeek] = useState<WeekSchedule | null>(null);
  const week = weekDraft ?? weekQuery.data;
  const scheduleUnavailable = !week || weekQuery.loading || Boolean(weekQuery.error);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    const field = pendingError.current;
    if (!field) return;
    pendingError.current = '';
    const target = form.current?.querySelector<HTMLElement>(
      field === 'week' && week && weekIsEmpty(week) ? '.trk-week button'
        : field === 'subjects' || field === 'levels' || field === 'durations' ? `[data-group="${field}"] button`
        : '[aria-invalid="true"]',
    );
    target?.focus({ preventScroll: true });
    (target?.closest('.trk-field') ?? target)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [errors, week]);
  const clearError = (key: string) => {
    setErrors((current) => current[key] ? { ...current, [key]: '' } : current);
  };
  const changeIntro = (value: string | null) => {
    markDirty();
    setIntroInput(value);
    clearError('introMinutes');
  };
  // ошибка поля исчезает, как только его начали исправлять
  const patch = (value: Partial<TutorProfileDraft>) => {
    markDirty();
    setDraft((d) => ({ ...d, ...value }));
    setErrors((current) => (Object.keys(value).some((key) => current[key]) ? Object.fromEntries(Object.entries(current).filter(([key]) => !(key in value))) : current));
  };
  const [attempt, setAttempt] = useState<{ route: string; kind: SaveKind; trigger: Element | null } | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const saveProfile = useMutation((value: Partial<TutorProfileDraft>) => saveWizardStep(() => api.saveMyProfile(value), 'сохранить шаг анкеты'));
  const saveWeek = useMutation((value: WeekSchedule) => saveWizardStep(() => api.saveWeek(value), 'сохранить расписание'));
  const publish = useMutation(() => saveWizardStep(() => api.submitMyProfile(), 'отправить анкету'));
  const saveError = attempt?.route === location.key ? { profile: saveProfile, week: saveWeek, publish }[attempt.kind].error : null;
  useLayoutEffect(() => {
    if (!saveError) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && active !== attempt?.trigger) return;
    feedback.current?.focus({ preventScroll: true });
    feedback.current?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  }, [saveError, attempt]);
  const photo = useMutation((file: File) => api.uploadPhoto(file));
  const busy = saveProfile.pending || saveWeek.pending || photo.pending;

  const offlineDraft = api.mode === 'mock' && draft.status === 'draft';
  const moderated = offlineDraft || draft.publicationPolicy === 'moderated';
  const validate = (): Record<string, string> => {
    const found: Record<string, string> = {};
    if (step === 1) {
      const name = lengthError(draft.name, 120, 2, 'Введите имя');
      if (name) found.name = name;
      if (moderated && !draft.photo) found.photo = 'Добавьте фото для проверки';
      if (!moderated && !draft.headline.trim()) found.headline = 'Напишите, чем вы занимаетесь';
      const about = lengthError(draft.about, 4000, moderated ? 0 : 40, 'Расскажите о себе подробнее: не меньше 40 символов');
      if (about) found.about = about;
    }
    if (step === 2) {
      if (!draft.subjects.length) found.subjects = 'Выберите хотя бы один предмет';
      if (!moderated && !draft.levels.length) found.levels = 'Выберите, с кем работаете';
      if (!moderated && !draft.experience) found.experience = 'Укажите опыт';
      const approach = lengthError(draft.approach, 4000);
      if (approach) found.approach = approach;
      const invalid = draft.education.map(achievementErrors).find((row) => row.title || row.text);
      if (invalid) found.education = invalid.title || invalid.text;
    }
    if (step === 3) {
      if (moderated && !draft.lessonFormat) found.lessonFormat = 'Выберите формат занятий';
      if (moderated && !draft.durations.length) found.durations = 'Выберите хотя бы одну длительность';
      if (!validPrice) found.price = priceRange;
      if (introInput !== null && (!Number.isInteger(introMinutes) || introMinutes < 5 || introMinutes > 60)) found.introMinutes = 'От 5 до 60 минут';
    }
    if (step === 4 && week) {
      const problem = weekProblem(week);
      if (problem) found.week = problem;
      else if (!moderated && weekIsEmpty(week)) found.week = 'Откройте хотя бы одно время, иначе записаться будет нельзя';
    }
    return found;
  };

  const next = async () => {
    if (busy || (step === 4 && scheduleUnavailable)) return;
    if(step===2&&draft.studyTopicKeys!==savedTopicKeys&&(topics.loading||topics.error||!topics.data)){
      toast('Не удалось проверить измененные темы. Обновите список, чтобы сохранить их.', 'info');return;
    }
    const submittedRevision = revision.current;
    const found = validate();
    setErrors(found);
    pendingError.current = Object.keys(found)[0] ?? '';
    if (pendingError.current) { setAttempt(null); return; }
    setAttempt({ route: location.key, kind: step === 4 ? 'week' : 'profile', trigger: document.activeElement });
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
      const saved = await saveProfile.run({ price, introMinutes, ...(moderated ? { lessonFormat: draft.lessonFormat, durations: draft.durations.length ? draft.durations : [60] } : {}) });
      if (!saved) return;
      setDraft((current) => ({ ...current, price: saved.price, introMinutes: saved.introMinutes }));
    } else if (step === 4 && (!week || !(await saveWeek.run(week)))) return;
    if (currentRoute.current !== location.key) return;
    if (submittedRevision !== revision.current) {
      toast('Чтобы сохранить новые правки, нажмите „Дальше“ ещё раз.', 'info');
      return;
    }
    clearDirty(step);setStep(step + 1);
  };

  const [finished, setFinished] = useState<string | null>(null);
  const submit = async () => {
    if (publish.pending || (!moderated && scheduleUnavailable)) return;
    if(dirtySteps.size){
      toast('Сначала сохраните незавершенные изменения.', 'info');setStep(Math.min(...dirtySteps));return;
    }
    setAttempt({ route: location.key, kind: 'publish', trigger: document.activeElement });
    const done = await publish.run();
    if (done?.editingVersionState === 'rejected') {
      toast('Изменения не отправлены. Внесите исправления.', 'info');
      return;
    }
    if (done) setFinished(done.status === 'review' ? 'Анкета отправлена на проверку' : done.editingVersionState === 'pending' ? 'Изменения отправлены на проверку' : 'Анкета сохранена');
  };

  return (
    <>
      {finished && <SuccessOverlay title={finished} onDone={() => { void navigate('/tutor/profile', { replace: true }); }} />}
      <WizardProgress step={step} total={STEPS.length} label={`Шаг ${step} из ${STEPS.length}`} />
      <div onClickCapture={event=>{
        if((dirtySteps.size||busy)&&event.target instanceof Element&&event.target.closest('a[aria-label="Выйти из редактирования"]')){
          event.preventDefault();event.stopPropagation();setConfirmExit(true);
        }
      }}><PageHeader className="p-tutor-wizard-heading" titleRef={title} title={STEPS[step - 1]} close={{ to: returnTo, label: "Выйти из редактирования" }} /></div>
      <ConfirmDialog open={confirmExit} title="Выйти из редактирования?" text="Несохраненные изменения будут потеряны. Сохраненные шаги останутся." confirmLabel="Выйти без сохранения" onClose={()=>setConfirmExit(false)} onConfirm={()=>void navigate(returnTo)}/>
      {(draft.status === 'hidden' || draft.editingVersionState === 'rejected') && draft.moderationNote?.trim() && (
        <Card as="aside" pad="sm" className="p-tutor-review-note">
          <details open={textLength(draft.moderationNote) <= 180}>
            <summary>Что исправить</summary>
            <p>{draft.moderationNote}</p>
          </details>
        </Card>
      )}
      <Card>
        <div ref={form} className="trk-form p-tutor-wizard" onFocusCapture={revealFocusedInput}>
          {step === 1 && (
            <div className="p-tutor-wizard-basics">
              <div className="p-tutor-wizard-portrait-column">
                <div className="trk-photo-wrap">
                  <div className="trk-photo-big">
                    {draft.photo ? <img src={draft.photo} alt={`Фото: ${draft.name || 'вы'}`} /> : <div className="trk-photo-empty">Фото не загружено</div>}
                  </div>
                  <FilePick round={draft.photo ? 'edit' : 'add'} icon={draft.photo ? 'edit' : 'plus'} accept="image/*" loading={photo.pending} onPick={async (file) => { const done = await photo.run(file); if (done) patch({ photo: done.url }); }}>{draft.photo ? 'Заменить фото' : 'Загрузить фото'}</FilePick>
                </div>
                <span className="muted sm">Лицо крупным планом, спокойный фон. Фото уменьшается автоматически.</span>
                <FormError error={photo.error} />
                {errors.photo && <span role="alert" className="trk-error">{errors.photo}</span>}
              </div>
              <div className="p-tutor-wizard-fields-column">
                <TextField label="Имя" value={draft.name} onChange={(e) => patch({ name: e.target.value })} error={errors.name} autoComplete="given-name" />
                <TextField label="Коротко о вас" value={draft.headline} onChange={(e) => patch({ headline: e.target.value })} error={errors.headline} placeholder="Готовлю к ОГЭ" hint={`Текст для карточки в каталоге, до ${TUTOR_HEADLINE_MAX_LENGTH} символов`} maxLength={TUTOR_HEADLINE_MAX_LENGTH} />
                <TextArea label="О себе" value={draft.about} onChange={(e) => patch({ about: e.target.value })} error={errors.about} rows={6} hint="Как проходят занятия, чем вы можете помочь ученику" />
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="p-tutor-wizard-method">
              <div className="p-tutor-wizard-method-teaching">
              {errors.subjects && <span role="alert" className="trk-error">{errors.subjects}</span>}
              <div data-group="subjects"><SubjectPicker value={draft.subjects} onChange={(v) => patch({ subjects: v })} /></div>
              <StudyTopicPicker topics={topics} subjects={draft.subjects} value={draft.studyTopicKeys} onChange={(v) => patch({ studyTopicKeys: v })} />
              <div data-group="levels"><OptionChips multiple options={LEVELS} value={draft.levels} onChange={(v) => patch({ levels: v })} label="С кем работаете" /></div>
              {errors.levels && <span role="alert" className="trk-error">{errors.levels}</span>}
              </div>
              <div className="p-tutor-wizard-method-experience">
              <SelectField aria-invalid={errors.experience ? true : undefined} label="Опыт преподавания" value={draft.experience} onChange={(e) => patch({ experience: e.target.value })} options={[{ value: '', label: 'Выберите' }, ...EXPERIENCE]} error={errors.experience} />
              <TextArea label="Подход к занятиям" value={draft.approach} onChange={(e) => patch({ approach: e.target.value })} rows={4} error={errors.approach} hint="Необязательно" />
              <Education showErrors={Boolean(errors.education)} value={draft.education} onChange={(education) => patch({ education })} />
              </div>
            </div>
          )}
          {step === 3 && (
            <>
              <TextField label={moderated ? "Цена за 60 минут, ₽" : "Цена за урок, ₽"} type="number" inputMode="numeric" min={300} max={15000} step={1} value={priceInput} onChange={(e) => { markDirty(); setPriceInput(e.target.value); clearError('price'); }} error={errors.price} hint={validPrice ? `Ученики увидят ${rub(studentPriceOf(price))}. Оплата напрямую вам` : priceInput ? priceRange : 'Урок длится 60 минут'} />
              {moderated && <>
                <SelectField label="Формат занятий" value={draft.lessonFormat ?? ''} onChange={e => patch({lessonFormat:e.target.value as TutorProfileDraft['lessonFormat']})} options={[{value:'',label:'Выберите'},{value:'online',label:'Онлайн'},{value:'in_person',label:'Очно'},{value:'both',label:'Онлайн или очно'}]} error={errors.lessonFormat} />
                <div data-group="durations">
                  <OptionChips multiple label="Длительность урока" value={draft.durations.map(String)} options={[...new Set([30,45,60,90,120,...draft.durations])].sort((a,b)=>a-b).map(n=>({value:String(n),label:n+' мин'}))} onChange={values=>patch({durations:values.map(Number).sort((a,b)=>a-b)})} isDisabled={value=>draft.durations.length>=6&&!draft.durations.includes(Number(value))}/>
                  {errors.durations&&<span role="alert" className="trk-error">{errors.durations}</span>}
                  <p className="muted sm">{draft.durations.length?'Можно выбрать несколько вариантов (до 6).':'Выберите хотя бы одну длительность.'}</p>
                  {validPrice&&draft.durations.length>0&&<p className="cap">{draft.durations.map(min=>min+' мин — '+rub(Math.round(studentPriceOf(price)*min/60))).join(' · ')}</p>}
                </div>
              </>}
              <Switch checked={introInput !== null} onChange={(on) => changeIntro(on ? '20' : null)} title="Бесплатное знакомство" text="Один раз на ученика, без оплаты." />
              {introInput !== null && <TextField label="Длительность знакомства, минут" type="number" inputMode="numeric" min={5} max={60} step={1} value={introInput} onChange={(e) => changeIntro(e.target.value)} error={errors.introMinutes} hint="От 5 до 60 минут" />}
            </>
          )}
          {step === 4 && (
            <>
              <p className="cap">{moderated ? 'Расписание необязательно. Без него ученики смогут написать вам.' : 'Отметьте, когда готовы вести уроки. Ученики записываются на целые часы, время московское.'}</p>
              {weekQuery.error
                ? <Note tone="bad" action={<Button variant="line" size="s" onClick={weekQuery.reload}>Повторить</Button>}>Не удалось загрузить расписание.</Note>
                : scheduleUnavailable
                  ? <output className="muted sm">Загружаем расписание…</output>
                  : week && <>
                    {errors.week && weekIsEmpty(week) && <span role="alert" className="trk-error">{errors.week}</span>}
                    <div className="p-tutor-wizard-week"><WeekEditor value={week} showError={Boolean(errors.week)} onChange={(value) => { markDirty(); setWeek(value); clearError('week'); }} /></div>
                  </>}
            </>
          )}
          {step === 5 && draft.publicationPolicy === 'moderated' && api.getPreviewContacts && <PreviewContactCheck />}
          {(step === 1 || step === 5) && offlineDraft && <Note>{staticDraftNotice}</Note>}
          {step === 5 && <Finish draft={offlineDraft ? {...draft,publicationPolicy:'moderated'} : draft} week={scheduleUnavailable ? undefined : week} weekLoading={weekQuery.loading} />}
          {saveError && <div className="p-tutor-wizard-feedback" ref={feedback} tabIndex={-1}><FormError error={saveError} /></div>}
          <div className="trk-actions p-tutor-wizard-actions">
            {step > 1 && <Button variant="fill" disabled={busy} onClick={() => setStep(step - 1)}>Назад</Button>}
            {step < STEPS.length
              ? step === 4 && scheduleUnavailable && moderated
                ? <Button onClick={() => setStep(5)}>Пропустить расписание</Button>
                : <Button onClick={next} disabled={step === 4 && scheduleUnavailable} loading={busy}>Дальше</Button>
              : offlineDraft ? <Button onClick={()=>dirtySteps.size?setConfirmExit(true):void navigate('/tutor/profile')}>К моей анкете</Button>
              : <Button onClick={submit} disabled={!moderated && scheduleUnavailable} loading={publish.pending}>{draft.status === 'hidden' || draft.status === 'review' || (moderated && draft.status === 'draft') ? 'Отправить на проверку' : moderated ? 'Сохранить анкету' : 'Опубликовать анкету'}</Button>}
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

function Education({ value, onChange, showErrors }: { showErrors: boolean; value: Achievement[]; onChange: (v: Achievement[]) => void }) {
  const set = (i: number, part: Partial<Achievement>) => onChange(value.map((x, j) => (j === i ? { ...x, ...part } : x)));
  return (
    <div className="g12">
      <CardTitle>Образование и достижения</CardTitle>
      {value.map((a, i) => {
        const errors = showErrors ? achievementErrors(a) : undefined;
        return <div className="trk-edu" key={i}>
          <TextField label="Название" error={errors?.title} value={a.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Бакалавр, МГУ, 2022" />
          <TextArea label="Пояснение" rows={2} error={errors?.text} value={a.text} onChange={(e) => set(i, { text: e.target.value })} />
          <IconButton icon="trash" label="Удалить достижение" onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>;
      })}
      {value.length < 5 ? <Button variant="line" size="s" onClick={() => onChange([...value,{title:'',text:''}])}>Добавить достижение</Button> : <p className="muted sm">Добавлено 5 из 5 достижений.</p>}
    </div>
  );
}

/** Последний шаг: документы и сводка перед публикацией. */
function Finish({ draft, week, weekLoading }: { draft: TutorProfileDraft; week?: WeekSchedule; weekLoading: boolean }) {
  const toast = useToast();
  const docs = useQuery('my-documents', () => api.listDocuments());
  const docsSection = useRef<HTMLElement>(null);
  const retryFocus = useRef(false);
  useLayoutEffect(() => {
    if (!retryFocus.current || docs.loading) return;
    retryFocus.current = false;
    const section = docsSection.current;
    if (document.activeElement !== document.body && !section?.contains(document.activeElement)) return;
    (docs.error ? section?.querySelector('button') : section)?.focus({ preventScroll: true });
  }, [docs.loading, docs.error]);
  const upload = useMutation((file: File) => api.uploadDocument(file.name.replace(/\.[^.]+$/, ''), file));
  const atLimit=!docs.loading&&!docs.error&&(docs.data?.length??0)>=20;
  // фото и подробное описание сервер не требует, поэтому не называем их обязательными
  const checks: [string, boolean, string?][] = [
    draft.publicationPolicy === 'moderated' ? ['Фото', Boolean(draft.photo)] : ['Фото и описание', Boolean(draft.photo) && textLength(draft.about) >= 40, 'Лучше добавить'],
    draft.publicationPolicy === 'moderated' ? ['Предметы', draft.subjects.length > 0] : ['Предметы и опыт', draft.subjects.length > 0 && Boolean(draft.experience)],
    ['Цена', draft.price > 0],
    ['Время для записи', Boolean(week && !weekIsEmpty(week)), !week ? weekLoading ? 'Проверяем…' : 'Не удалось проверить' : draft.publicationPolicy === 'moderated' ? 'Необязательно' : undefined],
  ];
  return (
    <>
      <section className="trk-docs p-tutor-wizard-docs" ref={docsSection} tabIndex={-1} aria-label="Документы">
        <CardTitle>Документы</CardTitle>
        <div className="g4"><p>Диплом или сертификат необязательны.</p><p className="muted">{TUTOR_DOCUMENT_VISIBILITY}</p><p className="muted sm">{TUTOR_DOCUMENT_FORMAT}</p></div>
        {docs.loading && !docs.data && <output className="muted sm">Загружаем список документов…</output>}
        {docs.error && (
          <Note tone="bad" action={<Button variant="line" size="s" onClick={() => {
            retryFocus.current = true;
            docs.reload();
          }}>Повторить</Button>}>
            Не удалось загрузить список документов.
          </Note>
        )}
        {!docs.error&&!docs.loading&&(docs.data ?? []).length > 0 && (
          <ul className="trk-docrows">
            {(docs.data ?? []).map((d) => {
              const status = ownerDocumentStatus(d);
              return <li key={d.id}><span>{d.title}</span><Status tone={status.tone}>{status.text}</Status></li>;
            })}
          </ul>
        )}
        <FormError error={upload.error} />
        {atLimit&&<Note tone="plain" action={<Button variant="line" size="s" to="/tutor/documents">К документам</Button>}>Достигнут лимит в 20 документов. Загрузка необязательна для публикации.</Note>}
        <div className="trk-docs-upload">
          <FilePick accept={TUTOR_DOCUMENT_ACCEPT} loading={upload.pending} disabled={docs.loading||!!docs.error||!docs.data||atLimit} onPick={async (file) => { const result = await upload.run(file);
            if (result) {
              const missing = attachmentUnavailable(result);
              toast(missing ? 'Файл недоступен для проверки' : 'Документ отправлен на проверку', missing ? 'info' : 'ok');
              docs.reload();
            } }}>Загрузить документ</FilePick>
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
