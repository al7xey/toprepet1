import { useState } from 'react';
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
  const action = useMutation((approve: boolean) =>
    api.adminModerateDocument(doc.id, approve, approve ? undefined : reason || undefined, comment),
  );
  const decide = async (approve: boolean) => {
    const next = await action.run(approve);
    if (next) onModerated(next);
  };
  return (
    <div className="g8">
      <b>{doc.title}</b>
      {doc.downloadUrl && (
        <a href={doc.downloadUrl} target="_blank" rel="noopener noreferrer">
          Скачать документ
        </a>
      )}
      <span className="muted">
        {doc.status === 'checking'
          ? 'Ожидает проверки'
          : doc.status === 'approved'
            ? 'Проверен'
            : 'Отклонён'}
      </span>
      {doc.status === 'checking' && !doc.downloadUrl && <p className="sm">Файл не приложен. Проверка станет доступна после загрузки документа.</p>}
      {doc.status === 'rejected' && doc.rejectionReason && <p className="cap">{rejectionReason[doc.rejectionReason].instruction} {doc.rejectionComment}</p>}
      {doc.status === 'checking' && doc.downloadUrl && !rejecting && (
        <div className="trk-actions">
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
            onClick={() => setRejecting(true)}
          >
            Отклонить документ
          </Button>
        </div>
      )}
      {doc.status === 'checking' && rejecting && <div className="trk-form">
        <SelectField label="Причина отклонения" value={reason} onChange={(e) => setReason(e.target.value as DocumentRejectionReason | '')}
          options={[{ value: '', label: 'Выберите причину' }, ...Object.entries(rejectionReason).map(([value, entry]) => ({ value, label: entry.label }))]} />
        <TextArea label={reason === 'other' ? 'Что нужно исправить' : 'Комментарий (необязательно)'} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
        <div className="trk-actions">
          <Button size="s" disabled={!reason || (reason === 'other' && !comment.trim())} loading={action.pending} onClick={() => void decide(false)}>Отклонить и сообщить</Button>
          <Button size="s" variant="line" disabled={action.pending} onClick={() => { action.reset(); setRejecting(false); }}>Назад</Button>
        </div>
      </div>}
      <FormError error={action.error} />
    </div>
  );
}
