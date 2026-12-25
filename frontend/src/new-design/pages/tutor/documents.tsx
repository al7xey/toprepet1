import { TUTOR_DOCUMENT_ACCEPT, TUTOR_DOCUMENT_FORMAT, TUTOR_DOCUMENT_VISIBILITY } from '../../lib/tutor-document-upload';
import { attachmentUnavailable, ownerDocumentStatus } from '../../lib/document-status';
import '../shared/workspace-records.css';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { rejectionReason } from '../../lib/document-rejection';
import type { TutorDocument } from '../../api/types';
import { api } from '../../api';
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
  Status,
  TextField,
} from '../../ui';

export default function DocumentsPage() {
  const [title, setTitle] = useState('');
  const [removing, setRemoving] = useState<TutorDocument | null>(null);
  const toast = useToast();
  const remove = useMutation(async (id: string) => {
    await api.removeDocument(id);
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
  const loaded = !!docs.data;
  const replaced = useRef<string | null>(null);
  const [replacementId, setReplacementId] = useState<string | null>(null);
  const replacementError = useRef<HTMLDivElement>(null);
  const uploadError = useRef<HTMLDivElement>(null);
  const uploadEditor = useRef<HTMLDivElement>(null);
  const replace = useMutation((id: string, file: File) => api.replaceDocument(id, file));
  useEffect(() => {
    if (!replace.error || !replacementError.current) return;
    replacementError.current.focus({ preventScroll: true });
    replacementError.current.scrollIntoView({ block: 'center' });
  }, [replace.error, replacementId]);
  useEffect(() => {
    // Переходим к документу из уведомления при открытии, не при каждом обновлении списка.
    if (loaded && /^#replace-[a-zA-Z0-9_-]+$/.test(hash)) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center' });
  }, [loaded, hash, key]);
  useEffect(() => {
    if (!replaced.current) return;
    const info = document.getElementById(`replace-${replaced.current}`)?.querySelector<HTMLElement>('.trk-doc-info');
    replaced.current = null;
    info?.focus({ preventScroll: true });
    info?.scrollIntoView({ block: 'center' });
  }, [docs.data]);
  const upload = useMutation((file: File) =>
    api.uploadDocument(
      title.trim() || file.name.replace(/\.[^.]+$/, '') || 'Документ',
      file,
    ),
  );
  useEffect(() => {
    if (!upload.error || !uploadError.current) return;
    uploadError.current.focus({ preventScroll: true });
    uploadError.current.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [upload.error]);
  const documentBusy = upload.pending || replace.pending || remove.pending;
  return (
    <AppLayout role="tutor">
      <PageHeader
        title="Документы"
        back={{ to: '/tutor/profile', label: 'Анкета' }}
        actions={!!docs.data?.length && <Button variant="line" onClick={()=>{
          const field = uploadEditor.current?.querySelector('input:not([type=file])');
          if (field instanceof HTMLElement) {
            field.focus({ preventScroll: true });
            field.scrollIntoView({ block: 'center', behavior: 'instant' });
          }
        }}>Добавить документ</Button>}
      />
      <QueryView query={docs} loading={<output className="muted">Загружаем документы…</output>}>
        {(items) => items.length ? (
          <div className="wr-records">
            {[...items].sort((a,b) => Number(b.status === 'rejected') - Number(a.status === 'rejected')).map((doc) => (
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
                {doc.status === 'rejected' && <div className="g8">
                  <p className="cap">{doc.rejectionReason ? rejectionReason[doc.rejectionReason].instruction : 'Загрузите исправленный документ.'}</p>
                  {doc.rejectionComment && <p className="cap">Комментарий: {doc.rejectionComment}</p>}
                  <FilePick accept={TUTOR_DOCUMENT_ACCEPT} loading={replace.pending && replacementId === doc.id} disabled={documentBusy}
                    onPick={async (file) => {
                      setReplacementId(doc.id);
                      const next = await replace.run(doc.id, file);
                      if (next) {
                        replaced.current = next.id;
                        docs.setData((items) => (items ?? []).map((item) => item.id === next.id ? next : item));
                        toast(attachmentUnavailable(next) ? 'Файл недоступен для проверки' : 'Замена отправлена на проверку', attachmentUnavailable(next) ? 'info' : 'ok');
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
          </div>
        ) : null}
      </QueryView>
      <Card className="wr-document-upload">
        <div className="trk-form" ref={uploadEditor}>
          <div className="wr-document-copy"><h2 className="trk-cardtitle">{docs.data?.length ? 'Новый документ' : 'Дипломы и сертификаты'}</h2>
            <p>{TUTOR_DOCUMENT_VISIBILITY}</p>
            <span className="muted">{TUTOR_DOCUMENT_FORMAT}</span>
          </div>
          <TextField
            label="Название документа (необязательно)"
            name="documentTitle"
            autoComplete="off"
            value={title}
            disabled={upload.pending}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            placeholder="Например, диплом…"
          />
          <FilePick
            accept={TUTOR_DOCUMENT_ACCEPT}
            loading={upload.pending}
            disabled={documentBusy}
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

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
        title="Удалить документ?"
        text={
          removing?.status === 'approved'
            ? 'Файл будет удалён. Если это единственный проверенный документ, отметка о проверке исчезнет из анкеты.'
            : 'Файл будет удалён. При необходимости вы сможете загрузить исправленный документ.'
        }
        confirmLabel="Удалить"
        variant="danger"
        pending={remove.pending}
        error={remove.error}
      />
    </AppLayout>
  );
}
