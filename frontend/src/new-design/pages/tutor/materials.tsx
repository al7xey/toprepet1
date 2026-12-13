import { useRef, useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { TutorMaterial } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, ConfirmDialog, EmptyState, FormError, PageHeader, QueryView, TextArea, TextField, useToast } from '../../ui';

/** Бесплатные материалы: показываются в анкете, помогают ученику познакомиться с подачей репетитора. */
export default function TutorMaterialsPage() {
  const toast = useToast();
  const list = useQuery('my-materials', () => api.listMyMaterials());
  const [removing, setRemoving] = useState<TutorMaterial | null>(null);
  const [form, setForm] = useState({ title: '', subject: '', body: '' });
  const revision = useRef(0);
  const add = useMutation((draft: typeof form) => api.addMaterial(draft));
  const remove = useMutation(async (material: TutorMaterial) => { await api.removeMaterial(material.id, Boolean(material.publishedTopicUrl)); list.reload(); toast('Материал убран'); return true; });
  const submit = async () => {
    const submitted = revision.current;
    if (!(await add.run(form))) return;
    list.reload();
    // A slow response confirms only the submitted version, not later edits.
    if (revision.current !== submitted) {
      toast('Материал добавлен. Новые правки остались в форме.', 'info');
      return;
    }
    setForm({ title: '', subject: '', body: '' });
    toast('Материал добавлен в анкету');
  };
  return (
    <AppLayout role="tutor">
      <PageHeader title="Бесплатные материалы" back={{ to: '/tutor/students', label: 'Ученики' }} />
      <Card>
        <form className="lr-form" onChange={() => { revision.current += 1; }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <TextField label="Название" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <TextField label="Предмет" value={form.subject} maxLength={80} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          <TextArea label="Текст материала" rows={6} value={form.body} maxLength={4000} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <FormError error={add.error} />
          <Button type="submit" loading={add.pending} disabled={!form.title.trim() || !form.body.trim()}>Добавить в анкету</Button>
        </form>
      </Card>
      <QueryView query={list} empty={(items) => (items.length ? null : <EmptyState icon="book" title="Материалов пока нет" text="Добавьте короткий разбор темы или подборку задач: ученики увидят его в вашей анкете." />)}>
        {(items) => (
          <div className="lh-list">
            {items.map((m) => (
              <Card key={m.id} pad="sm" className="lh-record">
                <b>{m.title}</b>{m.subject && <small className="muted">{m.subject}</small>}
                <p>{m.body}</p>
                <Button variant="line" size="s" onClick={() => { remove.reset(); setRemoving(m); }}>Удалить</Button>
              </Card>
            ))}
          </div>
        )}
      </QueryView>
      <ConfirmDialog open={removing !== null} onClose={() => { if (!remove.pending) { setRemoving(null); if (remove.error) list.reload(); } }}
        title={removing?.publishedTopicUrl ? 'Снять опубликованный разбор?' : 'Удалить материал?'}
        text={removing?.publishedTopicUrl ? <>Он исчезнет из анкеты и по адресу <code>{removing.publishedTopicUrl}</code>. Проверенные версии сохранятся у редактора.</> : 'Он исчезнет из вашей анкеты.'}
        confirmLabel={removing?.publishedTopicUrl ? 'Снять разбор' : 'Удалить'} variant="danger"
        pending={remove.pending} error={remove.error} onConfirm={async () => { if (removing && await remove.run(removing)) setRemoving(null); }} />
    </AppLayout>
  );
}
