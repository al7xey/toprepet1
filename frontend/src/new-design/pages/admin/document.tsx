import { useId, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import type { DocumentRejectionReason, TutorDocument } from '../../api/types';
import { Button, FormError, SelectField, TextArea } from '../../ui';
import { rejectionReason } from '../../lib/document-rejection';

export function Document({
  document: doc,
  onModerated,
}: {
  document: TutorDocument;
  onModerated: (doc: TutorDocument) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<DocumentRejectionReason | ''>('');
  const [comment, setComment] = useState('');
  const reasonId = useId();
  const status = useRef<HTMLSpanElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const focusNext = useRef<'reason' | 'reject' | 'status' | null>(null);
  const action = useMutation((approve: boolean) =>
    api.adminModerateDocument(doc.id, approve, approve ? undefined : reason || undefined, comment),
  );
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
  }, [doc.status, reasonId, rejecting]);

  return (
    <div className="g8">
      <b>{doc.title}</b>
      {doc.downloadUrl && (
        <a href={doc.downloadUrl} target="_blank" rel="noopener noreferrer">
          Скачать документ
        </a>
      )}
      <span className="muted" tabIndex={-1} ref={status}>
        {doc.status === 'checking'
          ? 'Ожидает проверки'
          : doc.status === 'approved'
            ? 'Проверен'
            : 'Отклонён'}
      </span>
      {doc.status === 'checking' && !doc.downloadUrl && <p className="sm">Файл не приложен. Проверка станет доступна после загрузки документа.</p>}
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
        <SelectField id={reasonId} label="Причина отклонения" value={reason} onChange={(e) => setReason(e.target.value as DocumentRejectionReason | '')}
          options={[{ value: '', label: 'Выберите причину' }, ...Object.entries(rejectionReason).map(([value, entry]) => ({ value, label: entry.label }))]} />
        <TextArea label={reason === 'other' ? 'Что нужно исправить' : 'Комментарий (необязательно)'} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
        <div className="trk-actions">
          <Button size="s" disabled={!reason || (reason === 'other' && !comment.trim())} loading={action.pending} onClick={() => void decide(false)}>Отклонить и сообщить</Button>
          <Button size="s" variant="line" disabled={action.pending} onClick={() => { action.reset(); setReason(''); setComment(''); focusNext.current = 'reject'; setRejecting(false); }}>Назад</Button>
        </div>
      </div>}
      <FormError error={action.error} />
    </div>
  );
}
