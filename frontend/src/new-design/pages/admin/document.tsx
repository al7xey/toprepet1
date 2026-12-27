import { useId, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api';
import { useMutation } from '../../api/hooks';
import type { DocumentRejectionReason, TutorDocument } from '../../api/types';
import { Button, FormError, Status, SelectField, TextArea } from '../../ui';
import { rejectionReason } from '../../lib/document-rejection';

interface DocumentProps {
  document: TutorDocument;
  titleLevel?: 2 | 4;
  onModerated: (doc: TutorDocument) => void;
  loadCurrent: (id: string) => Promise<TutorDocument | undefined>;
}

export function Document(props: DocumentProps) {
  const block = useRef<HTMLDivElement>(null);
  const focusVersion = useRef<number | null>(null);
  useLayoutEffect(() => {
    const focusRevision = focusVersion.current;
    focusVersion.current = null;
    if (focusRevision !== props.document.revision) return;
    const target = block.current?.querySelector<HTMLElement>('a, [data-document-status]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [props.document.revision]);
  const recover = (doc: TutorDocument) => {
    const active = document.activeElement;
    focusVersion.current = active === document.body || block.current?.contains(active) ? doc.revision : null;
    props.onModerated(doc);
  };
  // A new file needs a clean moderation form even when its ID has not changed.
  return <div ref={block}><DocumentReview key={props.document.revision} {...props} onRecovered={recover} /></div>;
}

function DocumentReview({ document: doc, onModerated, loadCurrent, onRecovered, titleLevel = 2 }: DocumentProps & { onRecovered: (doc: TutorDocument) => void }) {
  const Title = titleLevel === 4 ? 'h4' : 'h2';
  const missingFile = doc.status === 'checking' && !doc.downloadUrl;
  const [changed, setChanged] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<DocumentRejectionReason | ''>('');
  const [comment, setComment] = useState('');
  const reasonId = useId();
  const status = useRef<HTMLSpanElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const focusNext = useRef<'reason' | 'reject' | 'status' | null>(null);
  const action = useMutation(async (approve: boolean) => {
    try {
      return await api.adminModerateDocument(doc.id, approve, approve ? undefined : reason || undefined, comment, doc.revision);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'document_changed') throw error;
      focusNext.current = 'status';
      setChanged(true);
      return null;
    }
  });
  const reload = useMutation(async () => {
    const current = await loadCurrent(doc.id);
    if (!current) throw new ApiError('Документа нет в списке. Его могли уже проверить или удалить.');
    if (current.revision <= doc.revision) throw new ApiError('Новая версия ещё не появилась. Попробуйте обновить документ ещё раз.');
    return current;
  });
  const loadNewVersion = async () => {
    const current = await reload.run();
    if (current) onRecovered(current);
  };
  const decide = async (approve: boolean) => {
    const next = await action.run(approve);
    if (next) {
      focusNext.current = 'status';
      onModerated(next);
    }
  };

  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    // Keep keyboard users at the changed part of this document, not at the top of the queue.
    const element = next === 'reason' ? document.getElementById(reasonId)
      : next === 'reject' ? choices.current?.querySelector<HTMLButtonElement>('button:last-child')
      : status.current;
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'center' });
  }, [changed, doc.status, reasonId, rejecting]);

  if (changed) return (
    <div className="wr-doc-review">
      <Title className="trk-cardtitle wr-record-name">{doc.title}</Title>
      <span tabIndex={-1} ref={status} role="alert">Документ заменён. Обновите его перед проверкой.</span>
      <div className="trk-actions">
        <Button size="s" variant="line" aria-disabled={reload.pending} onClick={() => void loadNewVersion()}>
          {reload.pending ? 'Обновляем документ…' : 'Обновить документ'}
        </Button>
      </div>
      <FormError error={reload.error} />
    </div>
  );

  return (
    <div className="wr-doc-review">
      <Title className="trk-cardtitle wr-record-name">{doc.title}</Title>
      {doc.downloadUrl && (
        <Button variant="line" size="s" href={doc.downloadUrl}>
          Скачать документ
        </Button>
      )}
      <span className="muted" tabIndex={-1} ref={status} data-document-status>
        <Status tone={doc.status === 'approved' ? 'ok' : doc.status === 'rejected' ? 'bad' : 'neutral'}>{doc.status === 'checking'
          ? (missingFile ? 'Файл не приложен' : 'Ожидает проверки')
          : doc.status === 'approved'
            ? 'Проверен'
            : 'Отклонён'}</Status>
      </span>
      {missingFile && <p className="sm">Проверить документ можно только после загрузки файла.</p>}
      {doc.status === 'rejected' && doc.rejectionReason && <p className="cap">{rejectionReason[doc.rejectionReason].instruction} {doc.rejectionComment}</p>}
      {doc.status === 'checking' && doc.downloadUrl && !rejecting && (
        <div className="trk-actions" ref={choices}>
          <Button
            size="s"
            loading={action.pending}
            onClick={() => void decide(true)}
          >
            Подтвердить документ
          </Button>
          <Button
            size="s"
            variant="line"
            disabled={action.pending}
            onClick={() => { action.reset(); focusNext.current = 'reason'; setRejecting(true); }}
          >
            Отклонить документ
          </Button>
        </div>
      )}
      {doc.status === 'checking' && rejecting && <div className="trk-form">
        <SelectField id={reasonId} label="Причина отклонения" disabled={action.pending} value={reason} onChange={(e) => { setReason(e.target.value as DocumentRejectionReason | ''); action.reset(); }}
          options={[{ value: '', label: 'Выберите причину' }, ...Object.entries(rejectionReason).map(([value, entry]) => ({ value, label: entry.label }))]} />
        <TextArea label={reason === 'other' ? 'Что нужно исправить' : 'Комментарий (необязательно)'} hint={reason==='other'?'Обязательное пояснение, до 500 символов.':undefined} disabled={action.pending} value={comment} onChange={(e) => { setComment(e.target.value); action.reset(); }} maxLength={500} />
        <div className="trk-actions">
          <Button size="s" variant="line" className="trk-step-back" disabled={action.pending} onClick={() => { action.reset(); setReason(''); setComment(''); focusNext.current = 'reject'; setRejecting(false); }}>Назад</Button>
          <Button size="s" disabled={!reason || (reason === 'other' && !comment.trim())} loading={action.pending} onClick={() => void decide(false)}>Отклонить и сообщить</Button>
        </div>
      </div>}
      <FormError error={action.error} />
    </div>
  );
}
