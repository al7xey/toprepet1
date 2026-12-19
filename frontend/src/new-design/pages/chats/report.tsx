import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { textLength } from '../../lib/request-limits';
import { Button, Checkbox, FormError, Icon, Modal, TextArea } from '../../ui';

export function ChatReportDialog({ id, alreadyBlocked, onClose, onBlock }: { id: string; alreadyBlocked: boolean; onClose: () => void; onBlock: () => void }) {
  const [reason, setReason] = useState('');
  const [block, setBlock] = useState(false);
  const [caseId, setCaseId] = useState('');
  const count = textLength(reason.trim());
  const receipt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (caseId) receipt.current?.focus({ preventScroll: true });
  }, [caseId]);
  const report = useMutation((message: string, alsoBlock: boolean) => api.reportConversation(id, message, alsoBlock));
  const submit = async () => {
    const result = await report.run(reason.trim(), block);
    if (!result) return;
    if (block) onBlock();
    setCaseId(result.id);
  };
  return <Modal open className="p-chat-report" dismissible={!report.pending} onClose={onClose} title={caseId ? 'Жалоба отправлена' : 'Пожаловаться на диалог'}
    footer={caseId ? <Button onClick={onClose}>Готово</Button> : <Button onClick={() => void submit()} disabled={count === 0 || count > 300} loading={report.pending}>Отправить жалобу</Button>}>
    {caseId ? <div ref={receipt} tabIndex={-1} className="p-report-receipt">
      <span className="p-report-token" aria-hidden="true"><Icon name="check" size={20} /></span>
      <p className="cap">Сохраните номер обращения. Результат появится в уведомлениях.</p><b>{caseId}</b>
    </div> : <>
      <TextArea label="Причина жалобы" value={reason} onChange={(e) => { setReason(e.target.value); report.reset(); }} disabled={report.pending}
        hint="Не добавляйте личные данные." error={count > 300 ? 'Сократите текст до 300 символов.' : undefined} />
      <p className={`p-report-counter sm ${count > 300 ? 'over' : 'muted'}`}>{count} из 300 символов</p>
      {!alreadyBlocked && <fieldset className="p-report-choice" disabled={report.pending}><Checkbox checked={block} onChange={setBlock}>Также заблокировать отправку сообщений в этом диалоге</Checkbox></fieldset>}
      <FormError error={report.error} />
    </>}
  </Modal>;
}
