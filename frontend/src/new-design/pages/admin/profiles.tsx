import { useState } from 'react';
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
  const [scope, setScope] = useState<Scope>('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const updateDocument = (next: TutorDocument) => queue.setData((prev) => (prev ?? []).map((item) => ({ ...item, documents: item.documents?.map((doc) => doc.id === next.id ? next : doc) })));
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
          <ul className="trk-admin-list">
            {shown.map((item) => {
              const p = item.profile;
              const st = p.status === 'published' && p.moderationPending ? { tone: 'wait' as const, label: 'Видна, ждёт проверки' } : STATUS[p.status] ?? STATUS.draft;
              return (
                <li key={item.tutorId}>
                  <button type="button" className="trk-admin-row" onClick={() => setOpenId(item.tutorId)}>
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
          actions={<Button variant="line" onClick={() => { setQuery(''); setScope('all'); }}>Показать все анкеты</Button>} />}
      </QueryView>
      {open && <ProfileModal item={open} onClose={() => setOpenId(null)} onDone={() => { queue.reload(); setOpenId(null); }} onDocumentChange={updateDocument} />}
    </AppLayout>
  );
}

function ProfileModal({ item, onClose, onDone, onDocumentChange }: { item: AdminProfile; onClose: () => void; onDone: () => void; onDocumentChange: (doc: TutorDocument) => void }) {
  const toast = useToast();
  const p = item.profile;
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const moderate = useMutation((approve: boolean, comment?: string) => api.adminModerateProfile(item.tutorId, approve, comment, item.submittedAt));
  const act = async (approve: boolean) => {
    if (await moderate.run(approve, approve ? undefined : note.trim())) { toast(approve ? 'Анкета доступна ученикам' : 'Анкета скрыта'); onDone(); }
  };
  const st = p.status === 'published' && p.moderationPending ? { tone: 'wait' as const, label: 'Видна, ждёт проверки' } : STATUS[p.status] ?? STATUS.draft;
  const canModerate = ['published', 'review', 'hidden'].includes(p.status);
  return (
    <Modal open onClose={onClose} title={p.name} footer={canModerate ? (rejecting
      ? <><Button variant="fill" disabled={moderate.pending} onClick={() => { moderate.reset(); setNote(''); setRejecting(false); }}>Назад</Button><Button disabled={!note.trim()} onClick={() => void act(false)} loading={moderate.pending}>Скрыть анкету</Button></>
      : <><Button variant="line" disabled={moderate.pending} onClick={() => setRejecting(true)}>Скрыть</Button><Button icon="check" onClick={() => void act(true)} loading={moderate.pending}>{p.status === 'hidden' ? 'Восстановить' : p.status === 'review' ? 'Одобрить' : 'Оставить в каталоге'}</Button></>) : undefined}>
      <div className="trk-admin-modal-head"><Avatar name={p.name} photo={p.photo} size={64} /><div><p className="muted">{p.headline || 'Без заголовка'}</p><Status tone={st.tone}>{st.label}</Status></div></div>
      {rejecting ? (
        <TextArea label="Комментарий для репетитора" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Например: загрузите фото, где хорошо видно лицо" />
      ) : (
        <>
          <Rows boxed rows={[['Почта', item.email || '—'], ['Цена за час', rub(p.price)], ['Знакомство', `${p.introMinutes} мин`], ['Фото', p.photo ? 'Загружено' : 'Нет фото']]} />
          <Tags items={p.subjects} />
          {item.documents?.map((doc) => <Document key={doc.id} document={doc} onModerated={onDocumentChange} />)}
          <details className="trk-admin-content"><summary>Содержание анкеты</summary><div className="g16"><p className="cap">{p.about}</p><p>{p.approach}</p>{p.education.map((entry, index) => <div key={index}><b>{entry.title}</b><p>{entry.text}</p></div>)}</div></details>
        </>
      )}
      <FormError error={moderate.error} />
    </Modal>
  );
}
