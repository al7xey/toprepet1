import './tutor-workspace.css';
import '../shared/workspace-records.css';
import './material-editor-surface.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { DisclosureSummary } from '../../ui/disclosure';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { TutorMaterial, TutorMaterialCreation } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { TUTOR_MATERIAL_COUNT_LIMIT } from '../../lib/request-limits';
import { Button, Card, ConfirmDialog, FormError, Note, PageHeader, QueryView, SearchField, TextArea, TextField, useToast } from '../../ui';
import {useTutorViewState} from './tutor-view-state';
import { useStudentsBack } from './student-tools-navigation';

type MaterialDraft = Pick<TutorMaterial,'title'|'subject'|'body'>;
type CreationAttempt = { key: string; input: MaterialDraft; revision: number };
type PendingCreation = { attempt: CreationAttempt; status: 'unknown' | 'not_found' };
const uncertainCreation = (error: unknown) => !(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500;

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
  const [materialQuery,setMaterialQuery] = useTutorViewState('materials-query');
  const [form, setForm] = useState<MaterialDraft>({ title: '', subject: '', body: '' });
  const revision = useRef(0);
  const [pendingCreate, setPendingCreate] = useState<PendingCreation | null>(null);
  const checkCreation = async (attempt: CreationAttempt): Promise<TutorMaterialCreation> => {
    try { return await api.getMaterialCreation(attempt.key); }
    catch (error) {
      if (error instanceof ApiError && [401,403].includes(error.status)) { setPendingCreate(null); list.reload(); }
      else setPendingCreate({ attempt, status:'unknown' });
      throw error;
    }
  };
  const add = useMutation(async (attempt: CreationAttempt): Promise<TutorMaterialCreation> => {
    try { return {status:'created',material:await api.addMaterial(attempt.input,attempt.key)}; }
    catch(error) {
      if (uncertainCreation(error)) return checkCreation(attempt);
      if (error instanceof ApiError && error.code==='material_deleted') return {status:'removed'};
      // A retry can meet a transient cap/rate limit after an uncertain earlier submission.
      // Keep the original key rather than silently start a new publication.
      if (pendingCreate?.attempt.key===attempt.key && error instanceof ApiError && (error.status===429 || error.code==='too_many')) {
        setPendingCreate({attempt,status:'unknown'}); throw error;
      }
      setPendingCreate(null);
      if (error instanceof ApiError && [401,403,404].includes(error.status)) list.reload();
      throw error;
    }
  });
  const verifyCreation=useMutation(checkCreation);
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
    const visibleTitles=Array.from(records.current?.querySelectorAll<HTMLElement>('[data-material-title]')??[]);
    focusIndex.current=visibleTitles.findIndex(title=>title.dataset.materialTitle===material.id);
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
    const target = titles?.[index] ?? titles?.[index - 1] ?? records.current?.querySelector<HTMLInputElement>('input[type=search]') ?? heading.current;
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

  const handleCreation = (attempt: CreationAttempt, result: TutorMaterialCreation | undefined) => {
    if (!result) return;
    add.reset(); verifyCreation.reset();
    if (result.status==='not_found') { setPendingCreate({attempt,status:'not_found'}); return; }
    setPendingCreate(null);
    if (result.status==='removed') {
      list.reload();
      if (revision.current===attempt.revision) setForm({title:'',subject:'',body:''});
      toast('Материал уже удалён', 'info');
      return;
    }
    if (list.data) list.setData((items) => [result.material, ...(items ?? []).filter((item) => item.id !== result.material.id)]);
    list.reload();
    if (revision.current !== attempt.revision) {
      toast('Материал добавлен. Новые правки остались в форме.', 'info');
      return;
    }
    setForm({ title: '', subject: '', body: '' });
    const normalize=(text:string)=>text.toLocaleLowerCase('ru').replaceAll('ё','е').trim();
    if(normalize(materialQuery)&&!normalize(result.material.title+' '+result.material.subject).includes(normalize(materialQuery))){
      setMaterialQuery('');
      toast('Материал добавлен. Фильтр сброшен, чтобы показать новый.', 'info');
    }else toast('Материал добавлен в анкету');
  };
  const submit = async (retry?: CreationAttempt) => {
    if (add.pending || verifyCreation.pending || (!retry && (pendingCreate || atLimit || !canWrite))) return;
    const attempt=retry ?? {input:{...form},key:crypto.randomUUID(),revision:revision.current};
    submitSource.current={element:document.activeElement,revision:attempt.revision};
    handleCreation(attempt,await add.run(attempt));
  };
  const verifyPending = async () => {
    if (!pendingCreate || add.pending || verifyCreation.pending) return;
    const attempt=pendingCreate.attempt;
    handleCreation(attempt,await verifyCreation.run(attempt));
  };
  const editor = (
    <Card className="wr-material-editor">
        <h2 className="trk-cardtitle">Новый материал</h2>
        <form ref={editorForm} className="lr-form" onChange={() => { revision.current += 1; }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <TextField required label="Название" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <TextField label="Предмет (необязательно)" value={form.subject} maxLength={80} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          <TextArea required label="Текст материала" hint="После добавления текст будет виден ученикам в вашей анкете." rows={6} value={form.body} maxLength={4000} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          {pendingCreate ? <div ref={submitError} tabIndex={-1}>
            <Note tone={pendingCreate.status==='unknown'?'bad':'plain'}>{pendingCreate.status==='unknown'
              ? <>Не удалось подтвердить добавление «{pendingCreate.attempt.input.title}». {verifyCreation.error?'Повторите проверку позже.':''}</>
              : <>Материал «{pendingCreate.attempt.input.title}» пока не добавлен.{(form.title!==pendingCreate.attempt.input.title || form.subject!==pendingCreate.attempt.input.subject || form.body!==pendingCreate.attempt.input.body)?' Повторится отправленная версия; новые правки останутся в форме.':''}</>}
            </Note>
          </div> : add.error && <div ref={submitError} tabIndex={-1}><FormError error={add.error} /></div>}
          {pendingCreate ? <Button loading={add.pending||verifyCreation.pending} onClick={() => pendingCreate.status==='unknown'?void verifyPending():void submit(pendingCreate.attempt)}>{pendingCreate.status==='unknown'?'Проверить добавление':'Повторить добавление'}</Button>
            : <Button type="submit" loading={add.pending} disabled={!canWrite || atLimit || !form.title.trim() || !form.body.trim()}>Добавить в анкету</Button>}
        </form>
      </Card>
  );
  return (
    <AppLayout role="tutor">
      <PageHeader titleRef={heading} title="Бесплатные материалы" back={back} />
      {(api.proMaterials || (canWrite && !pendingCreate && !atLimit && !!list.data?.length)) && <div className="trk-actions">
        {canWrite && !pendingCreate && !atLimit && !!list.data?.length && <Button onClick={() => {
          const field = editorForm.current?.querySelector('input');
          field?.focus({ preventScroll: true });
          field?.scrollIntoView({ block: 'center', behavior: 'instant' });
        }}>Добавить материал</Button>}
        {api.proMaterials && <Button variant="line" to="/tutor/pro-materials">Конструктор материалов Pro</Button>}
      </div>}
      <div className="p-tutor-materials-workspace">
      {atLimit ? <>
        <Note tone="plain">Достигнут лимит в {TUTOR_MATERIAL_COUNT_LIMIT} материалов. Удалите один, чтобы добавить новый.</Note>
        {!pendingCreate && <details className="wr-material-draft"><summary>Черновик нового материала</summary>{editor}</details>}
      </> : null}
      {denied ? <Note tone="plain">Нет доступа к материалам.</Note> : <QueryView query={list} empty={(items) => (items.length ? null : <Card className="p-tutor-material-empty"><h2 className="trk-cardtitle">Мои материалы</h2><p className="muted">Материалов пока нет</p><p className="muted sm">Добавленные материалы будут доступны в вашей анкете.</p></Card>)}>
        {(items) => {
          const needle=materialQuery.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
          const matches=needle?items.filter(m=>[m.title,m.subject].join(' ').toLocaleLowerCase('ru').replaceAll('ё','е').includes(needle)):items;
          return <div ref={records} className="lh-list p-tutor-material-list">
            <div className="p-tutor-list-tools"><h2 className="trk-cardtitle">Мои материалы</h2><span className="muted sm">{items.length} из {TUTOR_MATERIAL_COUNT_LIMIT}</span></div>
            {(items.length>4||!!needle) && <SearchField label="Поиск материалов" placeholder="Название или предмет" value={materialQuery} onChange={setMaterialQuery}/>}
            {!matches.length && <Note tone="plain" action={<Button variant="line" size="s" onClick={()=>setMaterialQuery('')}>Все материалы</Button>}>Материалы не найдены.</Note>}
            {matches.map((m) => (
              <Card key={m.id} pad="sm" className="lh-record wr-material-entry">
                <h2 className="trk-cardtitle wr-record-name" data-material-title={m.id} tabIndex={-1}>{m.publishedTopicUrl && /^\/learn\/[\w-]{1,50}\/[\w-]{1,50}\/?$/.test(m.publishedTopicUrl)
                  ? <Link className="wr-published-topic" to={m.publishedTopicUrl}>{m.title}</Link> : m.title}</h2>{m.subject && <small className="muted">{m.subject}</small>}
                {m.body.length > 360 || m.body.split('\n').length > 5
                  ? <details className="p-tutor-long-material"><DisclosureSummary>Текст материала</DisclosureSummary><p>{m.body}</p></details>
                  : <p>{m.body}</p>}
                <Button variant="line" size="s" disabled={!canWrite} aria-label={`${checks.has(m.id) ? 'Проверить удаление материала' : 'Удалить материал'} «${m.title}»`} onClick={() => { remove.reset(); verifyRemove.reset(); setRemoving(m); }}>{checks.has(m.id) ? 'Проверить удаление' : 'Удалить'}</Button>
              </Card>
            ))}
          </div>;
        }}
      </QueryView>}
      {!denied && (pendingCreate || (!atLimit && (list.data !== undefined || form.title || form.body || form.subject))) && editor}
      </div>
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
