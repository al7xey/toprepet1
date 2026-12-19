import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Document } from './document';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { AdminProfile, TutorDocument } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import { Avatar, Button, EmptyState, FormError, IconButton, Modal, PageHeader, QueryView, Rows, SearchField, SelectField, Status, Tabs, Tags, TextArea, useToast } from '../../ui';

type Scope = 'all' | 'review' | 'published' | 'hidden';
const STATUS: Record<string, { tone: 'ok' | 'wait' | 'bad' | 'neutral'; label: string }> = {
  published: { tone: 'ok', label: 'В каталоге' },
  review: { tone: 'wait', label: 'На проверке' },
  hidden: { tone: 'neutral', label: 'Скрыта' },
  draft: { tone: 'neutral', label: 'Черновик' },
};

/** Компактный список анкет: поиск, фильтр по статусу, просмотр и модерация в окне. */
export default function AdminProfilesPage() {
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
  const fits = (scope: Scope, item: AdminProfile) => scope === 'all' || item.profile.status === scope || (scope === 'review' && item.profile.moderationPending);
  const count = (s: Scope) => items.filter((i) => fits(s, i)).length;
  const scopes: { value: Scope; label: string; count?: number }[] = [
    { value: 'all', label: 'Все' },
    { value: 'review', label: 'На проверке', count: queue.data ? count('review') : undefined },
    { value: 'published', label: 'В каталоге' },
    { value: 'hidden', label: 'Скрытые' },
  ];
  const q = query.trim().toLowerCase();
  const shown = items.filter((i) => fits(scope, i) && (!q || i.profile.name.toLowerCase().includes(q) || i.email.toLowerCase().includes(q) || i.profile.subjects.join(' ').toLowerCase().includes(q)));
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
  return (
    <AppLayout role="admin">
      <PageHeader title="Анкеты репетиторов" lead="Проверьте анкету, документы и решите: оставить в каталоге или скрыть." actions={<IconButton icon="repeat" label="Обновить список" onClick={queue.reload} />} />
      <div className="trk-admin-tools-row">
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
          <ul ref={listRef} className="trk-admin-list">
            {shown.map((item, index) => {
              const p = item.profile;
              const st = p.status === 'published' && p.moderationPending ? { tone: 'wait' as const, label: 'Видна, ждёт проверки' } : STATUS[p.status] ?? STATUS.draft;
              return (
                <li key={item.tutorId}>
                  <button ref={index === 0 ? firstResult : undefined} type="button" className="trk-admin-row" onClick={(event) => { opener.current = event.currentTarget; setOpenId(item.tutorId); }}>
                    <span className="trk-sr">Открыть анкету: </span>
                    <Avatar name={p.name} photo={p.photo} size={48} />
                    <span className="trk-admin-row-main"><b>{p.name}</b><span>{p.subjects.join(', ') || 'Предметы не указаны'}</span></span>
                    <span className="trk-admin-row-price tn">{rub(p.price)}</span>
                    <Status tone={st.tone}>{st.label}</Status>
                    {item.documents?.length ? <span className="trk-admin-row-docs">{item.documents.length} док.</span> : <span className="trk-admin-row-docs muted">—</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon="search" title="Ничего не нашлось" text="Измените поиск или выберите другой статус."
          actions={<Button variant="line" onClick={() => { focusOnReset.current = true; setQuery(''); setScope('all'); }}><span ref={resetLabel}>Показать все анкеты</span></Button>} />}
      </QueryView>
      {open && <ProfileModal item={open} onClose={() => setOpenId(null)} onDone={() => {
        decision.current = { row: opener.current, index: shown.indexOf(open) };
        opener.current = null;
        queue.reload();
        setOpenId(null);
      }} onDocumentChange={updateDocument} loadDocument={async (id) =>
        (await api.adminProfileQueue()).find((item) => item.tutorId === open.tutorId)?.documents?.find((doc) => doc.id === id)
      } />}
    </AppLayout>
  );
}

function ProfileModal({ item, onClose, onDone, onDocumentChange, loadDocument }: { item: AdminProfile; onClose: () => void; onDone: () => void; onDocumentChange: (doc: TutorDocument) => void; loadDocument: (id: string) => Promise<TutorDocument | undefined> }) {
  const toast = useToast();
  const p = item.profile;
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
  const moderate = useMutation((approve: boolean, comment?: string) => api.adminModerateProfile(item.tutorId, approve, comment, item.submittedAt));
  const act = async (approve: boolean) => {
    if (await moderate.run(approve, approve ? undefined : note.trim())) { toast(approve ? 'Анкета доступна ученикам' : 'Анкета скрыта'); onDone(); }
  };
  const st = p.status === 'published' && p.moderationPending ? { tone: 'wait' as const, label: 'Видна, ждёт проверки' } : STATUS[p.status] ?? STATUS.draft;
  const canModerate = ['published', 'review', 'hidden'].includes(p.status);
  return (
    <Modal open className="trk-profile-review" onClose={onClose} title={p.name} footer={canModerate ? (rejecting
      ? <><Button variant="fill" disabled={moderate.pending} onClick={() => { moderate.reset(); setNote(''); setRejecting(false); }}>Назад</Button><Button disabled={!note.trim()} onClick={() => void act(false)} loading={moderate.pending}>Скрыть анкету</Button></>
      : <><Button key="hide" className="trk-profile-hide" variant="line" disabled={moderate.pending} onClick={() => setRejecting(true)}>Скрыть</Button><Button icon="check" onClick={() => void act(true)} loading={moderate.pending}>{p.status === 'hidden' ? 'Восстановить' : p.status === 'review' ? 'Одобрить' : 'Оставить в каталоге'}</Button></>) : undefined}>
      <div ref={heading} className="trk-admin-modal-head"><Avatar name={p.name} photo={p.photo} size={64} /><div><p className="muted">{p.headline || 'Без заголовка'}</p><Status tone={st.tone}>{st.label}</Status></div></div>
      {rejecting ? (
        <TextArea label="Комментарий для репетитора" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Например: загрузите фото, где хорошо видно лицо" />
      ) : (
        <>
          <Rows boxed rows={[['Почта', item.email || '—'], ['Цена за час', rub(p.price)], ['Знакомство', `${p.introMinutes} мин`], ['Фото', p.photo ? 'Загружено' : 'Нет фото']]} />
          <Tags items={p.subjects} />
          {item.documents?.map((doc) => <Document key={doc.id} document={doc} onModerated={onDocumentChange} loadCurrent={loadDocument} />)}
          <details className="trk-admin-content"><summary>Содержание анкеты</summary><div className="g16"><p className="cap">{p.about}</p><p>{p.approach}</p>{p.education.map((entry, index) => <div key={index}><b>{entry.title}</b><p>{entry.text}</p></div>)}</div></details>
        </>
      )}
      <FormError error={moderate.error} />
    </Modal>
  );
}
