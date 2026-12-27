import './tutor-workspace.css';
import { TUTOR_DOCUMENT_ACCEPT, TUTOR_DOCUMENT_FORMAT, TUTOR_DOCUMENT_VISIBILITY } from '../../lib/tutor-document-upload';
import { attachmentUnavailable, ownerDocumentStatus } from '../../lib/document-status';
import '../shared/workspace-records.css';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { rejectionReason } from '../../lib/document-rejection';
import type { TutorDocument } from '../../api/types';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import {
  ConfirmDialog,
  useToast,
  Card,
  FilePick,
  FormError,
  Button,
  IconButton,
  PageHeader,
  QueryView,
  SearchField,
  Status,
  TextField,
} from '../../ui';

export default function DocumentsPage() {
  const [title, setTitle] = useState('');
  const [query,setQuery]=useState(''),[rejectedOnly,setRejectedOnly]=useState(false);
  const [removing, setRemoving] = useState<TutorDocument | null>(null);
  const toast = useToast();
  const remove = useMutation(async (id: string) => {
    try {
      await api.removeDocument(id);
    } catch (error) {
      // The response can fail after deletion. A successful owner-list read
      // showing this exact ID absent is sufficient; do not mutate it twice.
      if (error instanceof ApiError && [401,403].includes(error.status)) throw error;
      const latest = await api.listDocuments().catch(() => null);
      if (!latest || latest.some(doc => doc.id === id)) throw error;
    }
    return id;
  });
  const confirmRemove = async () => {
    if (!removing) return;
    const id = await remove.run(removing.id);
    if (id) {
      docs.setData((prev) => (prev ?? []).filter((doc) => doc.id !== id));
      setRemoving(null);
      toast('Документ удалён');
    }
  };
  const docs = useQuery('documents', () => api.listDocuments());
  const { hash, key } = useLocation();
  const [filterRoute,setFilterRoute]=useState(key);
  if(filterRoute!==key){setFilterRoute(key);if(/^#replace-[a-zA-Z0-9_-]+$/.test(hash)){setQuery('');setRejectedOnly(false);}}
  const loaded = !!docs.data;
  const replaced = useRef<string | null>(null);
  const [replacementId, setReplacementId] = useState<string | null>(null);
  const replacementError = useRef<HTMLDivElement>(null);
  const uploadError = useRef<HTMLDivElement>(null);
  const uploadEditor = useRef<HTMLDivElement>(null);
  const replace = useMutation(async (doc: TutorDocument, file: File) => {
    try {
      return { next: await api.replaceDocument(doc.id, file), reconciled: false };
    } catch (error) {
      if (error instanceof ApiError && [400,401,403,413,415,422].includes(error.status)) throw error;
      // A newer revision proves the stale rejected-file editor is no longer
      // valid, but not that a concurrent replacement was ours. Show current
      // authoritative state without claiming the identity of the uploaded file.
      const current = (await api.listDocuments().catch(() => null))?.find(item => item.id === doc.id);
      if (!current || (current.revision <= doc.revision && current.status === doc.status)) throw error;
      return { next: current, reconciled: true };
    }
  });
  useEffect(() => {
    if (!replace.error || !replacementError.current) return;
    replacementError.current.focus({ preventScroll: true });
    replacementError.current.scrollIntoView({ block: 'center' });
  }, [replace.error, replacementId]);
  useEffect(() => {
    // Переходим к документу из уведомления при открытии, не при каждом обновлении списка.
    if (loaded && !query && !rejectedOnly && /^#replace-[a-zA-Z0-9_-]+$/.test(hash)) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center' });
  }, [loaded, hash, key, query, rejectedOnly]);
  useEffect(() => {
    if (!replaced.current) return;
    const info = document.getElementById(`replace-${replaced.current}`)?.querySelector<HTMLElement>('.trk-doc-info');
    replaced.current = null;
    info?.focus({ preventScroll: true });
    info?.scrollIntoView({ block: 'center' });
  }, [docs.data]);
  const upload = useMutation(async(file: File) => {
    try{return await api.uploadDocument(title.trim() || file.name.replace(/\.[^.]+$/, '') || 'Документ',file);}
    catch(error){
      if(!(error instanceof ApiError)||error.status===0||error.status===408||error.status>=500){
        docs.reload();
        throw new ApiError('Не удалось подтвердить загрузку. Проверьте список документов перед повторной отправкой.',0);
      }
      throw error;
    }
  });
  useEffect(() => {
    if (!upload.error || !uploadError.current) return;
    uploadError.current.focus({ preventScroll: true });
    uploadError.current.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [upload.error]);
  const documentBusy = upload.pending || replace.pending || remove.pending || docs.loading || !!docs.error;
  const atLimit = !docs.loading && !docs.error && (docs.data?.length??0)>=20;
  const openUpload=()=>{
    const field=uploadEditor.current?.querySelector('input:not([type=file])');
    if(field instanceof HTMLElement){field.focus({preventScroll:true});field.scrollIntoView({block:'center',behavior:'instant'});}
  };
  return (
    <AppLayout role="tutor">
      <PageHeader
        title="Документы"
        back={{ to: '/tutor/profile', label: 'Анкета' }}
        actions={!!docs.data?.length && !atLimit && <Button variant="line" disabled={documentBusy} onClick={openUpload}>Добавить документ</Button>}
      />
      <div className="p-tutor-documents-workspace">
      {loaded && /^#replace-[a-zA-Z0-9_-]+$/.test(hash) && !docs.loading && !docs.error && docs.data && !docs.data.some(d=>d.id===hash.slice(9)) && <output>Документа из уведомления уже нет в вашем списке.</output>}
      <QueryView query={{...docs,data:docs.error?undefined:docs.data}} loading={<output className="muted">Загружаем документы…</output>}>
        {(items) => {
        if(!items.length)return null;
        const needle=query.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
        const matches=items.filter(d=>(!rejectedOnly||d.status==='rejected')&&(!needle||d.title.toLocaleLowerCase('ru').replaceAll('ё','е').includes(needle)));
        return (
          <section className="wr-records p-tutor-document-list" aria-label="Загруженные документы">
            <div className="p-tutor-list-tools"><span className="muted sm">Загружено: {items.length}</span>{(items.some(d=>d.status==='rejected')||rejectedOnly) && <Button size="s" variant="line" aria-pressed={rejectedOnly} onClick={()=>setRejectedOnly(v=>!v)}>Требуют замены: {items.filter(d=>d.status==='rejected').length}</Button>}</div>
            {(items.length>4||needle)&&<SearchField label="Поиск документов" placeholder="Название документа" value={query} onChange={setQuery}/>}
            {!matches.length&&<div className="trk-form"><p className="muted">Документы не найдены.</p><Button variant="line" size="s" onClick={()=>{setRejectedOnly(false);setQuery('');}}>Все документы</Button></div>}
            {[...matches].sort((a,b) => Number(b.status === 'rejected') - Number(a.status === 'rejected')).map((doc) => (
              <Card key={doc.id}>
                {/* название и статус слева, действия справа: так кнопки не теряются под текстом */}
                <div className="trk-doc-row wr-document-row" id={`replace-${doc.id}`}>
                  <div className="trk-doc-info" tabIndex={-1}>
                    <h2 className="trk-cardtitle wr-record-name">{doc.title}</h2>
                    <Status tone={ownerDocumentStatus(doc).tone}>{ownerDocumentStatus(doc).text}</Status>
                  </div>
                  <div className="trk-doc-actions">
                    {doc.downloadUrl && <Button href={doc.downloadUrl} variant="line" size="s">Скачать документ</Button>}
                    <IconButton icon="trash" label="Удалить документ" disabled={documentBusy} onClick={() => { remove.reset(); setRemoving(doc); }} />
                  </div>
                </div>
                {attachmentUnavailable(doc) && <div className="p-tutor-doc-recovery"><p className="muted sm">{atLimit ? 'Удалите недоступный документ, чтобы освободить место для нового.' : 'Добавьте новый документ, затем удалите этот.'}</p>{!atLimit&&<Button variant="line" size="s" disabled={documentBusy} onClick={openUpload}>Добавить заново</Button>}</div>}
                {doc.status === 'rejected' && <div className="g8">
                  <p className="cap">{doc.rejectionReason ? rejectionReason[doc.rejectionReason].instruction : 'Загрузите исправленный документ.'}</p>
                  {doc.rejectionComment && <p className="cap">Комментарий: {doc.rejectionComment}</p>}
                  <FilePick accept={TUTOR_DOCUMENT_ACCEPT} loading={replace.pending && replacementId === doc.id} disabled={documentBusy}
                    onPick={async (file) => {
                      setReplacementId(doc.id);
                      const result = await replace.run(doc, file);
                      if (result) {
                        const { next, reconciled } = result;
                        replaced.current = next.id;
                        docs.setData((items) => (items ?? []).map((item) => item.id === next.id ? next : item));
                        toast(reconciled ? 'Показано текущее состояние документа' : attachmentUnavailable(next) ? 'Файл недоступен для проверки' : 'Замена отправлена на проверку', reconciled || attachmentUnavailable(next) ? 'info' : 'ok');
                      }
                    }}>Заменить документ</FilePick>
                  {replacementId === doc.id && replace.error && (
                    <div tabIndex={-1} ref={replacementError}>
                      <FormError error={replace.error} />
                    </div>
                  )}
                </div>}
              </Card>
            ))}
          </section>
        );}}
      </QueryView>
      <Card className="wr-document-upload">
        <div className="trk-form" ref={uploadEditor}>
          <div className="wr-document-copy"><h2 className="trk-cardtitle">{docs.data?.length ? 'Новый документ' : 'Дипломы и сертификаты'}</h2>
            <p>{TUTOR_DOCUMENT_VISIBILITY}</p>
            <span className="muted">{TUTOR_DOCUMENT_FORMAT}</span>
          </div>
          {atLimit && <p className="muted sm">Достигнут лимит в 20 документов. Освободите место, прежде чем добавлять новый.</p>}
          <TextField
            label="Название документа (необязательно)"
            name="documentTitle"
            autoComplete="off"
            value={title}
            disabled={documentBusy || atLimit}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            placeholder="Например, диплом…"
          />
          <FilePick
            accept={TUTOR_DOCUMENT_ACCEPT}
            loading={upload.pending}
            disabled={documentBusy || atLimit || docs.loading || !!docs.error}
            onPick={async (file) => {
              const result = await upload.run(file);
              if (result) {
                setTitle('');
                docs.reload();
                toast(attachmentUnavailable(result) ? 'Файл недоступен для проверки' : 'Документ отправлен на проверку', attachmentUnavailable(result) ? 'info' : 'ok');
              }
            }}
          >
            Загрузить документ
          </FilePick>
          {upload.error && (
            <div tabIndex={-1} ref={uploadError}>
              <FormError error={upload.error} />
            </div>
          )}
        </div>
      </Card>
      </div>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
        title="Удалить документ?"
        text={
          removing?.status === 'approved'
            ? `Документ «${removing.title}» будет удален. Если это единственный проверенный документ, отметка о проверке исчезнет из анкеты.`
            : `Документ «${removing?.title ?? ""}» будет удален. При необходимости вы сможете загрузить исправленный документ.`
        }
        confirmLabel="Удалить"
        variant="danger"
        pending={remove.pending}
        error={remove.error}
      />
    </AppLayout>
  );
}
