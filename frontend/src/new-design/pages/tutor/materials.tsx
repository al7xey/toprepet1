import '../shared/workspace-records.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { TutorMaterial } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { TUTOR_MATERIAL_COUNT_LIMIT } from '../../lib/request-limits';
import { Button, Card, ConfirmDialog, FormError, Note, PageHeader, QueryView, TextArea, TextField, useToast } from '../../ui';
import { useStudentsBack } from './student-tools-navigation';

/** Бесплатные материалы: показываются в анкете, помогают ученику познакомиться с подачей репетитора. */
export default function TutorMaterialsPage() {
  const toast = useToast();
  const back = useStudentsBack();
  const list = useQuery('my-materials', () => api.listMyMaterials());
  const [removing, setRemoving] = useState<TutorMaterial | null>(null);
  const [form, setForm] = useState({ title: '', subject: '', body: '' });
  const revision = useRef(0);
  const add = useMutation((draft: typeof form) => api.addMaterial(draft));
  const heading = useRef<HTMLHeadingElement>(null);
  const submitError = useRef<HTMLDivElement>(null);
  const submitSource = useRef<{ element: Element | null; revision: number } | null>(null);
  const atLimit = (list.data?.length ?? 0) >= TUTOR_MATERIAL_COUNT_LIMIT;
  const editorForm = useRef<HTMLFormElement>(null);
  const records = useRef<HTMLDivElement>(null);
  const focusIndex = useRef<number | null>(null);
  const remove = useMutation(async (material: TutorMaterial) => {
    await api.removeMaterial(material.id, Boolean(material.publishedTopicUrl));
    focusIndex.current = list.data?.findIndex((item) => item.id === material.id) ?? -1;
    list.setData((items) => (items ?? []).filter((item) => item.id !== material.id));
    list.reload();
    toast('Материал убран');
    return true;
  });
  // После удаления у окна больше нет кнопки-источника. Фокус на заголовке
  // соседа, а не на следующем «Удалить»: повторный Enter безопасен.
  useLayoutEffect(() => {
    if (removing || focusIndex.current === null) return;
    const titles = records.current?.querySelectorAll<HTMLElement>('[data-material-title]');
    const index = focusIndex.current;
    focusIndex.current = null;
    const target = titles?.[index] ?? titles?.[index - 1] ?? heading.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [removing]);
  useLayoutEffect(() => {
    const submitted = submitSource.current;
    if (!add.error || !submitted || submitted.revision !== revision.current) return;
    if (document.activeElement !== document.body && document.activeElement !== submitted.element) return;
    submitError.current?.focus({ preventScroll: true });
    submitError.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [add.error]);

  const submit = async () => {
    if (atLimit || add.pending) return;
    const submitted = revision.current;
    submitSource.current = { element: document.activeElement, revision: submitted };
    const material = await add.run(form);
    if (!material) return;
    if (list.data) list.setData((items) => [material, ...(items ?? []).filter((item) => item.id !== material.id)]);
    list.reload();
    // A slow response confirms only the submitted version, not later edits.
    if (revision.current !== submitted) {
      toast('Материал добавлен. Новые правки остались в форме.', 'info');
      return;
    }
    setForm({ title: '', subject: '', body: '' });
    toast('Материал добавлен в анкету');
  };
  const editor = (
    <Card className="wr-material-editor">
        <form ref={editorForm} className="lr-form" onChange={() => { revision.current += 1; }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <TextField required label="Название" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <TextField label="Предмет (необязательно)" value={form.subject} maxLength={80} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          <TextArea required label="Текст материала" rows={6} value={form.body} maxLength={4000} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          {add.error && <div ref={submitError} tabIndex={-1}><FormError error={add.error} /></div>}
          <Button type="submit" loading={add.pending} disabled={atLimit || !form.title.trim() || !form.body.trim()}>Добавить в анкету</Button>
        </form>
      </Card>
  );
  return (
    <AppLayout role="tutor">
      <PageHeader titleRef={heading} title="Бесплатные материалы" back={back} />
      {(api.proMaterials || (!atLimit && !!list.data?.length)) && <div className="trk-actions">
        {!atLimit && !!list.data?.length && <Button onClick={() => {
          const field = editorForm.current?.querySelector('input');
          field?.focus({ preventScroll: true });
          field?.scrollIntoView({ block: 'center', behavior: 'instant' });
        }}>Добавить материал</Button>}
        {api.proMaterials && <Button variant="line" to="/tutor/pro-materials">Конструктор материалов Pro</Button>}
      </div>}
      {atLimit ? <>
        <Note tone="plain">Достигнут лимит в {TUTOR_MATERIAL_COUNT_LIMIT} материалов. Удалите один, чтобы добавить новый.</Note>
        <details className="wr-material-draft"><summary>Черновик нового материала</summary>{editor}</details>
      </> : null}
      <QueryView query={list} empty={(items) => (items.length ? null : <p className="muted">Материалов пока нет</p>)}>
        {(items) => (
          <div ref={records} className="lh-list">
            {items.map((m) => (
              <Card key={m.id} pad="sm" className="lh-record wr-material-entry">
                <h2 className="trk-cardtitle wr-record-name" data-material-title tabIndex={-1}>{m.publishedTopicUrl && /^\/learn\/[\w-]{1,50}\/[\w-]{1,50}\/?$/.test(m.publishedTopicUrl)
                  ? <Link className="wr-published-topic" to={m.publishedTopicUrl}>{m.title}</Link> : m.title}</h2>{m.subject && <small className="muted">{m.subject}</small>}
                <p>{m.body}</p>
                <Button variant="line" size="s" aria-label={`Удалить материал «${m.title}»`} onClick={() => { remove.reset(); setRemoving(m); }}>Удалить</Button>
              </Card>
            ))}
          </div>
        )}
      </QueryView>
      {!atLimit && editor}
      <ConfirmDialog open={removing !== null} onClose={() => { if (!remove.pending) { setRemoving(null); if (remove.error) list.reload(); } }}
        title={removing?.publishedTopicUrl ? 'Снять опубликованный разбор?' : 'Удалить материал?'}
        text={<>Материал «{removing?.title}» исчезнет из вашей анкеты{removing?.publishedTopicUrl ? <> и по адресу <code>{removing.publishedTopicUrl}</code>. Проверенные версии сохранятся у редактора.</> : '.'}</>}
        confirmLabel={removing?.publishedTopicUrl ? 'Снять разбор' : 'Удалить'} variant="danger"
        pending={remove.pending} error={remove.error} onConfirm={async () => { if (removing && await remove.run(removing)) setRemoving(null); }} />
    </AppLayout>
  );
}
