import { useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, ConfirmDialog, EmptyState, FormError, PageHeader, QueryView, TextArea, TextField, useToast } from '../../ui';

/** Бесплатные материалы: показываются в анкете, помогают ученику познакомиться с подачей репетитора. */
export default function TutorMaterialsPage() {
  const toast = useToast();
  const list = useQuery('my-materials', () => api.listMyMaterials());
  const [removing, setRemoving] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', subject: '', body: '' });
  const add = useMutation(() => api.addMaterial(form));
  const remove = useMutation(async (id: string) => { await api.removeMaterial(id); list.reload(); toast('Материал удалён'); });
  const submit = async () => { if (await add.run()) { setForm({ title: '', subject: '', body: '' }); list.reload(); toast('Материал добавлен в анкету'); } };
  return (
    <AppLayout role="tutor">
      <PageHeader title="Бесплатные материалы" back={{ to: '/tutor/students', label: 'Ученики' }} />
      <Card>
        <form className="lr-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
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
                <Button variant="line" size="s" onClick={() => setRemoving(m.id)}>Удалить</Button>
              </Card>
            ))}
          </div>
        )}
      </QueryView>
      <ConfirmDialog open={removing !== null} onClose={() => setRemoving(null)} title="Удалить материал?" text="Он исчезнет из вашей анкеты." confirmLabel="Удалить" variant="danger"
        pending={remove.pending} error={remove.error} onConfirm={async () => { if (removing) await remove.run(removing); setRemoving(null); }} />
    </AppLayout>
  );
}
