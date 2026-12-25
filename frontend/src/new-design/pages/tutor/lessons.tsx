import '../shared/lesson-list-layout.css';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ReadyCard } from './ready';
import { useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { Button, EmptyState, FormError, IconButton, LessonCard, LoadingList, Modal, Note, OptionChips, PageHeader, QueryView, Section, Tabs, TextArea, useToast } from '../../ui';

type Scope = 'upcoming' | 'past';
const DECLINE_REASONS = ['Это время занято', 'Не веду этот предмет', 'Не подходит уровень ученика', 'Другое'];

/** Причина отказа: обязательна, ученик увидит её в карточке урока. */
export function DeclineModal({ lesson, open, onClose, onDone }: { lesson: Lesson; open: boolean; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const decline = useMutation((text: string) => api.declineLesson(lesson.id, text));
  const submit = async () => {
    const text = reason === 'Другое' ? other.trim() : reason ?? '';
    if (!text) return;
    const updated = await decline.run(text);
    if (updated) { setReason(null); setOther(''); onDone(updated); }
  };
  const ready = reason !== null && (reason !== 'Другое' || other.trim().length > 0);
  return (
    <Modal open={open} onClose={onClose} dismissible={!decline.pending} title="Отклонить запись?" footer={<><Button variant="fill" onClick={onClose} disabled={decline.pending}>Не отклонять</Button><Button variant="danger" onClick={submit} disabled={!ready} loading={decline.pending}>Отклонить</Button></>}>
      <p className="cap">{lesson.studentName} · {lessonWhenLabel(lesson.start)}</p>
      <OptionChips options={DECLINE_REASONS} value={reason} onChange={setReason} label="Причина" />
      {reason === 'Другое' && <TextArea label="Что написать ученику" value={other} onChange={(e) => setOther(e.target.value)} rows={3} />}
      <FormError error={decline.error} />
    </Modal>
  );
}

/** Уроки репетитора: сверху — записи, которые ждут ответа; ниже — предстоящие и прошедшие. */
export default function TutorLessonsPage() {
  const toast = useToast();
  const now = useNow();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('scope') === 'past' ? 'past' : 'upcoming';
  function setScope(next: Scope) {
    const query = new URLSearchParams(params);
    if (next === 'past') query.set('scope', 'past');
    else query.delete('scope');
    setParams(query, { replace: true, state: location.state });
  }
  const [declining, setDeclining] = useState<Lesson | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const placement = useQuery(scope === 'upcoming' ? 'placement' : null, () => api.getPlacement());
  const lessons = useQuery(`lessons-${scope}`, () => api.listLessons(scope));
  const confirm = useMutation((id: string) => api.confirmLesson(id));
  const result = useMutation((input: { id: string; result: 'happened' | 'no_show_student' }) => api.markLessonResult(input.id, input.result));

  const refresh = lessons.reload;
  const answer = async (l: Lesson) => {
    setBusy(l.id);
    const done = await confirm.run(l.id);
    setBusy(null);
    if (done) { toast('Запись подтверждена'); refresh(); }
  };
  const mark = async (l: Lesson, value: 'happened' | 'no_show_student') => {
    setBusy(l.id);
    const done = await result.run({ id: l.id, result: value });
    setBusy(null);
    if (done) { toast(value === 'happened' ? 'Урок отмечен как состоявшийся' : 'Отметили: ученик не пришёл'); refresh(); }
  };
  const ended = (l: Lesson) => l.status === 'confirmed' && new Date(l.start).getTime() + l.durationMin * 60_000 < now;

  const canEnableReady = placement.data?.visible === true && !placement.error;
  return (
    <AppLayout role="tutor">
      <PageHeader title="Уроки" actions={<IconButton icon="clock" label="Расписание" to="/tutor/schedule" />} />
      <Tabs<Scope> reserveLabelWidth items={[{ value: 'upcoming', label: 'Предстоящие' }, { value: 'past', label: 'Прошедшие' }]} value={scope} onChange={setScope} />
      {profile.data?.status === 'draft' && (
        <Note tone="info" icon="edit" action={<Button size="s" to="/tutor/profile/edit">Заполнить анкету</Button>}>Анкета ещё не опубликована: ученики вас не видят. Это займёт около трёх минут.</Note>
      )}
      {scope === 'upcoming' && <ReadyCard canEnable={canEnableReady} />}
      <FormError error={confirm.error ?? result.error} />
      <QueryView
        query={lessons}
        loading={<LoadingList rows={3} height={132} />}
        empty={(items) => (items.length ? null : (
          scope === 'upcoming'
            ? <EmptyState icon="cal" title="Пока нет записей" text="Когда ученик запишется, урок появится здесь. Проверьте, что в расписании открыто время." actions={<Button to="/tutor/schedule">Открыть расписание</Button>} />
            : <EmptyState icon="cal" title="Прошедших уроков пока нет" text="Здесь появятся состоявшиеся и отменённые уроки." />
        ))}
      >
        {(items) => {
          // Use one result for the whole tab: a second request could hide
          // pending lessons on failure or briefly put one lesson in both lists.
          const needsAnswer = scope === 'upcoming' ? items.filter(l => l.status === 'pending') : [];
          const others = scope === 'upcoming' ? items.filter(l => l.status !== 'pending') : items;
          const schedule = others.length > 0 && <div className="trk-list ll-fit">
            {others.map((l) => (
              <LessonCard key={l.id} lesson={l} role="tutor" from={scope === 'past' ? '/tutor/lessons?scope=past' : undefined} actions={ended(l) ? <>
                <Button size="s" onClick={() => mark(l, 'happened')} loading={busy === l.id}>Урок состоялся</Button>
                <Button size="s" variant="fill" onClick={() => mark(l, 'no_show_student')}>Ученик не пришёл</Button>
              </> : undefined} />
            ))}
          </div>;
          return <>
            {needsAnswer.length > 0 && <Section title="Ждут подтверждения">
              <div className="trk-list ll-fit">{needsAnswer.map((l) => (
                <LessonCard key={l.id} lesson={l} role="tutor" actions={<>
                  <Button size="s" onClick={() => answer(l)} loading={busy === l.id}>Подтвердить запись</Button>
                  <Button size="s" variant="fill" onClick={() => setDeclining(l)}>Отклонить</Button>
                </>} />
              ))}</div>
            </Section>}
            {needsAnswer.length > 0 && schedule ? <Section title="В расписании">{schedule}</Section> : schedule}
          </>;
        }}
      </QueryView>
      {declining && <DeclineModal lesson={declining} open onClose={() => setDeclining(null)} onDone={() => { setDeclining(null); toast('Запись отклонена'); refresh(); }} />}
    </AppLayout>
  );
}
