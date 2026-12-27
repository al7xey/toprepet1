import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Document } from './document';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { AdminProfile, TutorDocument } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import '../shared/workspace-records.css';
import './profile-queue.css';
import { QueueAccessLost, queueAccessLost } from './queue-access';
import {queueSearch} from './queue-search';
import { Avatar, Button, EmptyState, FormError, Icon, IconButton, Modal, PageHeader, QueryView, Rows, SearchField, SelectField, Status, Tabs, Tags, TextArea, useToast } from '../../ui';

type Scope = 'all' | 'review' | 'published' | 'hidden';
const STATUS: Record<string, { tone: 'ok' | 'wait' | 'bad' | 'neutral'; label: string }> = {
  published: { tone: 'ok', label: 'В каталоге' },
  review: { tone: 'wait', label: 'На проверке' },
  hidden: { tone: 'neutral', label: 'Скрыта' },
  draft: { tone: 'neutral', label: 'Черновик' },
};
function profileStatus(p: AdminProfile['profile']) {
  if (p.status === 'published' && p.editingVersionState === 'pending') return { tone: 'wait' as const, label: 'Изменения на проверке' };
  if (p.status === 'published' && p.editingVersionState === 'rejected') return { tone: 'bad' as const, label: 'Изменения не одобрены' };
  return p.status === 'published' && p.moderationPending ? { tone: 'wait' as const, label: 'Видна, ждёт проверки' } : STATUS[p.status] ?? STATUS.draft;
}
const reviewTarget = (item: AdminProfile) => item.decisionRevision ?? item.submittedAt;

/** Компактный список анкет: поиск, фильтр по статусу, просмотр и модерация в окне. */
export default function AdminProfilesPage() {
  const toast = useToast();
  const queue = useQuery('admin-profiles', () => api.adminProfileQueue());
  // The queue status survives a reload. Names and emails never belong in the URL.
  const [params, setParams] = useSearchParams();
  const status = params.get('status');
  const scope: Scope = status === 'review' || status === 'published' || status === 'hidden' ? status : 'all';
  const setScope = (next: Scope) => setParams(next === 'all' ? {} : { status: next }, { replace: true });
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (openId || !opener.current) return;
    const row = opener.current;
    opener.current = null;
    if (row.isConnected) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [openId]);
  const updateDocument = (next: TutorDocument) => queue.setData((prev) => (prev ?? []).map((item) => ({ ...item, documents: item.documents?.map((doc) => doc.id === next.id && doc.revision <= next.revision ? next : doc) })));
  const items = queue.data ?? [];
  const fits = (scope: Scope, item: AdminProfile) => scope === 'all' || item.profile.status === scope ||
    (scope === 'review' && (item.profile.editingVersionState === 'pending' ||
      (item.profile.editingVersionState !== 'rejected' && item.profile.moderationPending)));
  const count = (s: Scope) => items.filter((i) => fits(s, i)).length;
  const scopes: { value: Scope; label: string; count?: number }[] = [
    { value: 'all', label: 'Все' },
    { value: 'review', label: 'На проверке', count: queue.data ? count('review') : undefined },
    { value: 'published', label: 'В каталоге' },
    { value: 'hidden', label: 'Скрытые' },
  ];
  const q = query.trim().toLowerCase();
  const shown = items.filter((i) => fits(scope, i) && queueSearch(query,i.profile.name,i.email,i.profile.subjects.join(' ')));
  const firstResult = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const resetLabel = useRef<HTMLSpanElement>(null);
  const decision = useRef<{ row: HTMLButtonElement | null; index: number } | null>(null);
  useLayoutEffect(() => {
    const pending = decision.current;
    if (!pending || queue.loading) return;
    decision.current = null;
    if (queue.error || openId) return;
    // A decision may remove the opener from the filtered list. Do not steal focus
    // if the moderator has moved on while the queue was refreshing.
    const active = document.activeElement;
    if (active !== document.body && active !== pending.row) return;
    const rows = listRef.current?.querySelectorAll<HTMLButtonElement>('.trk-admin-row');
    const target = pending.row?.isConnected ? pending.row
      : rows?.[Math.max(0, Math.min(pending.index, rows.length - 1))] ?? resetLabel.current?.closest('button');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [queue.loading, queue.error, openId]);
  const focusOnReset = useRef(false);
  useLayoutEffect(() => {
    if (!focusOnReset.current || query || scope !== 'all') return;
    focusOnReset.current = false;
    const row = firstResult.current;
    if (!row) return;
    row.focus({ preventScroll: true });
    // The URL reset scrolls to the top next frame. Check for the mobile dock afterwards.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== row) return;
        const { left, width, top, bottom } = row.getBoundingClientRect();
        if (![top + 2, (top + bottom) / 2, bottom - 2].every(y => row.contains(document.elementFromPoint(left + width / 2, y)))) {
          row.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [query, scope]);
  const open = items.find((i) => i.tutorId === openId) ?? null;
  if (queueAccessLost(queue.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Анкеты репетиторов" />
    <QueueAccessLost />
  </AppLayout>;
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading ap-queue-head" title="Анкеты репетиторов" actions={<IconButton icon="repeat" label="Обновить список" disabled={queue.loading} aria-busy={queue.loading} onClick={queue.reload} />} />
      <div className="trk-admin-tools-row ap-filters">
        <SearchField value={query} onChange={setQuery} label="Поиск анкеты" placeholder="Имя, почта или предмет" />
        <div className="trk-profile-filter">
          <SelectField label="Статус анкеты" value={scope} onChange={(event) => setScope(event.target.value as Scope)}
            options={scopes.map(({ value, label, count }) => ({ value, label: count ? `${label} (${count})` : label }))} />
        </div>
        <Tabs<Scope> items={scopes} value={scope} onChange={setScope} />
      </div>
      {queue.data && items.length > 0 && <output className="trk-queue-summary">Показано анкет: {shown.length} из {items.length}</output>}
      <QueryView query={queue} empty={(list) => list.length === 0 ? <EmptyState icon="school" title="Очередь пуста" text="Опубликованные и скрытые анкеты появятся здесь." /> : null}>
        {() => shown.length ? (
          <ul ref={listRef} className="trk-admin-list ap-queue">
            {shown.map((item, index) => {
              const p = item.profile;
              const st = profileStatus(p);
              return (
                <li key={item.tutorId}>
                  <button ref={index === 0 ? firstResult : undefined} type="button" className="trk-admin-row" onClick={(event) => { opener.current = event.currentTarget; setOpenId(item.tutorId); }}>
                    <span className="trk-sr">Открыть анкету: </span>
                    <Avatar name={p.name} photo={p.photo} size={44} />
                    <span className="trk-admin-row-main"><b>{p.name}</b><span>{p.subjects.join(', ') || 'Предметы не указаны'}</span></span>
                    <span className="trk-admin-row-price tn">{rub(p.price)} / ч</span>
                    <Status tone={st.tone}>{st.label}</Status>
                    <span className="trk-admin-row-docs">{item.documents?.length ? `Документы: ${item.documents.length}` : 'Без документов'}</span><Icon name="right" className="ap-row-arrow"/>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={scope === 'review' && !q ? 'school' : 'search'} title={scope === 'review' && !q ? 'Нет анкет на проверке' : 'Ничего не нашлось'} text={q ? 'Измените поиск или выберите другой статус.' : undefined}
          actions={<Button variant="line" onClick={() => { focusOnReset.current = true; setQuery(''); setScope('all'); }}><span ref={resetLabel}>Показать все анкеты</span></Button>} />}
      </QueryView>
      {open && <ProfileModal key={open.tutorId + ':' + reviewTarget(open)} item={open} onRefresh={async () => {
        const updated = await api.adminProfileQueue();
        const current = updated.find(row => row.tutorId === open.tutorId);
        if (current && reviewTarget(current) === reviewTarget(open)) throw new ApiError('Новая версия ещё не появилась. Попробуйте обновить анкету ещё раз.');
        queue.setData(updated);
        if (!current) {
          setOpenId(id => id === open.tutorId ? null : id);
          toast('Анкеты больше нет в очереди', 'info');
        }
      }} onClose={() => setOpenId(null)} onDone={(stillOpen) => {
        queue.reload();
        if (!stillOpen) return;
        decision.current = { row: opener.current, index: shown.indexOf(open) };
        opener.current = null;
        setOpenId(null);
      }} onDocumentChange={updateDocument} loadDocument={async (id) =>
        (await api.adminProfileQueue()).find((item) => item.tutorId === open.tutorId)?.documents?.find((doc) => doc.id === id)
      } />}
    </AppLayout>
  );
}

function ProfileModal({ item, onClose, onDone, onDocumentChange, loadDocument, onRefresh }: { item: AdminProfile; onRefresh: () => Promise<void>; onClose: () => void; onDone: (stillOpen: boolean) => void; onDocumentChange: (doc: TutorDocument) => void; loadDocument: (id: string) => Promise<TutorDocument | undefined> }) {
  const toast = useToast();
  const p = item.profile;
  const stagedPending = p.status === 'published' && p.editingVersionState === 'pending';
  const stagedRejected = p.status === 'published' && p.editingVersionState === 'rejected';
  const [rejecting, setRejecting] = useState(false);
  const heading = useRef<HTMLDivElement>(null);
  const previousStep = useRef(rejecting);
  useLayoutEffect(() => {
    if (previousStep.current === rejecting) return;
    previousStep.current = rejecting;
    // The longer profile can push the already focused action outside the visible sheet.
    const action = heading.current?.closest('dialog')?.querySelector<HTMLElement>(
      rejecting ? 'textarea' : '.trk-profile-hide',
    );
    if (!action) return;
    action.focus({ preventScroll: true });
    action.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [rejecting]);
  const [note, setNote] = useState('');
  const [changed, setChanged] = useState(false);
  // The moderator may close this sheet and work on another while the decision is saved.
  const sheetOpen = useRef(false);
  useLayoutEffect(() => {
    sheetOpen.current = true;
    return () => { sheetOpen.current = false; };
  }, []);
  const refresh = useMutation(onRefresh);
  const moderate = useMutation(async (approve: boolean, comment?: string) => {
    try { return await api.adminModerateProfile(item.tutorId, approve, comment, item.submittedAt, item.decisionRevision); }
    catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'profile_changed') throw error;
      setChanged(true);
      return null;
    }
  });
  const act = async (approve: boolean) => {
    const saved = await moderate.run(approve, approve ? undefined : note.trim());
    if (!saved) return;
    const message = saved.status === 'published' && saved.editingVersionState === 'rejected'
      ? 'Изменения возвращены на доработку'
      : stagedPending && saved.status === 'published' ? 'Изменения опубликованы'
      : saved.status === 'hidden' ? 'Анкета скрыта' : 'Анкета доступна ученикам';
    toast(sheetOpen.current ? message : `${message}: ${p.name}`);
    onDone(sheetOpen.current);
  };
  const st = profileStatus(p);
  if (changed) return <Modal key="stale" open onClose={onClose} title={p.name} footer={
    <Button loading={refresh.pending} onClick={() => void refresh.run()}>Показать обновлённую анкету</Button>
  }>
    <output className="ap-stale-notice">Анкета изменилась. Решение не сохранено.</output>
    <FormError error={refresh.error} />
  </Modal>;
  const canModerate = ['published', 'review', 'hidden'].includes(p.status);
  const extendedName = p.name.length > 72;
  // A clean, already published profile is inspected via X. Posting an
  // approval here unnecessarily notifies the tutor that the listing is published.
  const cleanPublished = p.status === 'published' && !p.moderationPending && !stagedPending && !stagedRejected;
  const keepPublished = cleanPublished && !rejecting;
  const needsApproval = !stagedRejected && !cleanPublished;
  const topics = p.studyTopicKeys ?? [];
  const hasContent = Boolean(p.about?.trim() || p.approach?.trim() || p.education.length || topics.length);
  const rejectLabel = stagedPending ? 'Вернуть изменения' : stagedRejected ? 'Скрыть действующую анкету' : 'Скрыть';
  const confirmRejectLabel = stagedPending ? 'Вернуть на доработку' : stagedRejected ? 'Скрыть действующую анкету' : 'Скрыть анкету';
  const approveLabel = stagedPending ? 'Одобрить изменения' : p.status === 'hidden' ? 'Восстановить' : 'Одобрить';
  return (
    <Modal open width={760} className={`trk-profile-review${keepPublished ? ' ap-review-keep' : ''}`} onClose={onClose} title={extendedName ? 'Проверка анкеты' : p.name} footer={canModerate ? (rejecting
      ? <><Button variant="fill" disabled={moderate.pending} onClick={() => { moderate.reset(); setNote(''); setRejecting(false); }}>Назад</Button><Button disabled={!note.trim()} onClick={() => void act(false)} loading={moderate.pending}>{confirmRejectLabel}</Button></>
      : <>{p.status !== 'hidden' && <Button key="hide" className="trk-profile-hide" variant="line" disabled={moderate.pending} onClick={() => setRejecting(true)}>{rejectLabel}</Button>}{needsApproval && <Button
          onClick={() => void act(true)} loading={moderate.pending}>{approveLabel}</Button>}</>) : undefined}>
      {extendedName && <p className="ap-full-name">{p.name}</p>}
      <div ref={heading} className="trk-admin-modal-head ap-review-head"><Avatar name={p.name} photo={p.photo} size={64} /><div><p className="muted">{p.headline || 'Без заголовка'}</p><Status tone={st.tone}>{st.label}</Status></div></div>
      {stagedPending && <p className="muted sm">Действующая версия остается опубликованной.</p>}
      {stagedRejected && <p className="muted sm">Показаны отклоненные изменения, а не действующая версия.</p>}
      {rejecting ? (
        <>
          {stagedRejected && <p>Будет скрыта действующая опубликованная анкета.</p>}
          <TextArea label="Комментарий для репетитора" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Например: загрузите фото, где хорошо видно лицо" />
        </>
      ) : (
        <>
          {(p.status === 'hidden' || stagedRejected) && p.moderationNote?.trim() && <p className="wr-review-text"><b>{stagedRejected ? 'Причина возврата:' : 'Причина скрытия:'}</b> {p.moderationNote}</p>}
          <section className="ap-content-overview" aria-label="Обзор содержания анкеты">
            <p className="ap-review-preview">{p.about?.trim() || p.approach?.trim() || p.education[0]?.title || (topics.length ? `Темы: ${topics.join(', ')}` : 'Описание и образование не заполнены.')}</p>
          {hasContent && <details className="trk-admin-content ap-dialog-content">
            <summary onFocus={({ currentTarget }) => {
              if (currentTarget.matches(':focus-visible')) currentTarget.scrollIntoView({ block: 'nearest', behavior: 'instant' });
            }}>Содержание анкеты</summary>
            <div className="ap-profile-copy">
              {p.about && <p>{p.about}</p>}
              {p.approach && <p>{p.approach}</p>}
              {p.education.map((entry, index) => <div key={index}><b>{entry.title}</b><p>{entry.text}</p></div>)}
              {topics.length > 0 && <div><b>Темы</b><p>{topics.join(', ')}</p></div>}
            </div>
          </details>}
          </section>
          <Rows boxed rows={[
            ['Почта', <span key="contact-email" className="ap-review-email">{item.email || '—'}</span>],
            ['Цена за час', rub(p.price)],
            ...(p.introMinutes > 0 ? [['Знакомство', `${p.introMinutes} мин`] as [string, string]] : []),
            ['С кем работает', p.levels.join(', ') || 'Не указано'],
            ['Опыт', p.experience || 'Не указан'],
            ['Занятия', [p.lessonFormat ? { online: 'Онлайн', in_person: 'Очно', both: 'Онлайн или очно' }[p.lessonFormat] : '', p.durations.map(value => `${value} мин`).join(', ')].filter(Boolean).join(' · ') || 'Не указано'],
            ['Фото', p.photo ? 'Загружено' : 'Нет фото'],
          ]} />
          <Tags items={p.subjects} />
          {Boolean(item.documents?.length) && <section className="ap-body-group" aria-labelledby="ap-document-section">
            <h3 id="ap-document-section" className="trk-cardtitle">Документы</h3>
            <div className="ap-document-cards">
              {item.documents?.map((doc) => <article key={doc.id}><Document document={doc} titleLevel={4} onModerated={onDocumentChange} loadCurrent={loadDocument} /></article>)}
            </div>
          </section>}

        </>
      )}
      <FormError error={moderate.error} />
    </Modal>
  );
}
