import '../shared/workspace-records.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api';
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
  const [checks, setChecks] = useState<Set<string>>(new Set());
  const checking = !!removing && checks.has(removing.id);
  const denied = list.status === 401 || list.status === 403 || list.status === 404;
  const canWrite = list.data !== undefined && !list.loading && !list.error;
  const [form, setForm] = useState({ title: '', subject: '', body: '' });
  const revision = useRef(0);
  const add = useMutation((draft: typeof form) => api.addMaterial(draft));
  const heading = useRef<HTMLHeadingElement>(null);
  const submitError = useRef<HTMLDivElement>(null);
  const submitSource = useRef<{ element: Element | null; revision: number } | null>(null);
  const atLimit = !denied && (list.data?.length ?? 0) >= TUTOR_MATERIAL_COUNT_LIMIT;
  const editorForm = useRef<HTMLFormElement>(null);
  const records = useRef<HTMLDivElement>(null);
  const focusIndex = useRef<number | null>(null);
  const setCheck = (id: string, value: boolean) => setChecks((previous) => {
    const next = new Set(previous);
    if (value) next.add(id); else next.delete(id);
    return next;
  });
  const finishRemove = (material: TutorMaterial, actual?: TutorMaterial[]) => {
    focusIndex.current = list.data?.findIndex((item) => item.id === material.id) ?? -1;
    list.setData((items) => actual ?? (items ?? []).filter((item) => item.id !== material.id));
    if (!actual) list.reload();
    setCheck(material.id, false);
    toast('Материал убран');
  };
  const confirmRemoval = async (material: TutorMaterial) => {
    let actual: TutorMaterial[];
    try { actual = await api.listMyMaterials(); }
    catch (error) {
      if (error instanceof ApiError && [401,403,404].includes(error.status)) {
        setRemoving(null); list.reload();
      } else setCheck(material.id, true);
      throw error;
    }
    if (!actual.some((item) => item.id === material.id)) { finishRemove(material, actual); return true; }
    list.setData(actual); setCheck(material.id, false);
    return false;
  };
  const remove = useMutation(async (material: TutorMaterial) => {
    try { await api.removeMaterial(material.id, Boolean(material.publishedTopicUrl)); }
    catch (error) {
      // The write may have removed the published topic despite a lost response. Read before another delete.
      if (!(error instanceof ApiError) || error.status === 0 || error.status === 404 || error.status >= 500) {
        if (await confirmRemoval(material)) return true;
      } else if ([401,403].includes(error.status)) { setRemoving(null); list.reload(); }
      throw error;
    }
    finishRemove(material);
    return true;
  });
  const verifyRemove = useMutation(async (material: TutorMaterial) => {
    const removed = await confirmRemoval(material);
    remove.reset();
    if (!removed) toast('Материал еще в анкете. Можно удалить его.', 'info');
    return removed;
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
    if (atLimit || add.pending || !canWrite) return;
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
          <Button type="submit" loading={add.pending} disabled={!canWrite || atLimit || !form.title.trim() || !form.body.trim()}>Добавить в анкету</Button>
        </form>
      </Card>
  );
  return (
    <AppLayout role="tutor">
      <PageHeader titleRef={heading} title="Бесплатные материалы" back={back} />
      {(api.proMaterials || (canWrite && !atLimit && !!list.data?.length)) && <div className="trk-actions">
        {canWrite && !atLimit && !!list.data?.length && <Button onClick={() => {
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
      {denied ? <Note tone="plain">Нет доступа к материалам.</Note> : <QueryView query={list} empty={(items) => (items.length ? null : <p className="muted">Материалов пока нет</p>)}>
        {(items) => (
          <div ref={records} className="lh-list">
            {items.map((m) => (
              <Card key={m.id} pad="sm" className="lh-record wr-material-entry">
                <h2 className="trk-cardtitle wr-record-name" data-material-title tabIndex={-1}>{m.publishedTopicUrl && /^\/learn\/[\w-]{1,50}\/[\w-]{1,50}\/?$/.test(m.publishedTopicUrl)
                  ? <Link className="wr-published-topic" to={m.publishedTopicUrl}>{m.title}</Link> : m.title}</h2>{m.subject && <small className="muted">{m.subject}</small>}
                <p>{m.body}</p>
                <Button variant="line" size="s" aria-label={`${checks.has(m.id) ? 'Проверить удаление материала' : 'Удалить материал'} «${m.title}»`} onClick={() => { remove.reset(); verifyRemove.reset(); setRemoving(m); }}>{checks.has(m.id) ? 'Проверить удаление' : 'Удалить'}</Button>
              </Card>
            ))}
          </div>
        )}
      </QueryView>}
      {!atLimit && !denied && (list.data !== undefined || form.title || form.body || form.subject) && editor}
      <ConfirmDialog open={removing !== null} onClose={() => {
        if (!remove.pending && !verifyRemove.pending) { setRemoving(null); if (remove.error && !checking) list.reload(); }
      }}
        title={checking ? 'Удаление материала' : removing?.publishedTopicUrl ? 'Снять опубликованный разбор?' : 'Удалить материал?'}
        text={checking ? 'Не удалось подтвердить удаление. Проверьте, остался ли материал в вашей анкете.' : <>Материал «{removing?.title}» исчезнет из вашей анкеты{removing?.publishedTopicUrl ? <> и по адресу <code>{removing.publishedTopicUrl}</code>. Проверенные версии сохранятся у редактора.</> : '.'}</>}
        confirmLabel={checking ? 'Проверить удаление' : removing?.publishedTopicUrl ? 'Снять разбор' : 'Удалить'} variant={checking ? 'primary' : 'danger'}
        pending={remove.pending || verifyRemove.pending} error={checking ? verifyRemove.error || remove.error : remove.error}
        onConfirm={async () => { if (removing && await (checking ? verifyRemove : remove).run(removing)) setRemoving(null); }} />
    </AppLayout>
  );
}
