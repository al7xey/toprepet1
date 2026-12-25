import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api';
import { useMutation } from '../../api/hooks';
import { textLength } from '../../lib/request-limits';
import { Button, Checkbox, FormError, Icon, Modal, TextArea } from '../../ui';

export function ChatReportDialog({ id, alreadyBlocked, onClose, onBlock }: { id: string; alreadyBlocked: boolean; onClose: () => void; onBlock: () => void }) {
  const [reason, setReason] = useState('');
  const [block, setBlock] = useState(false);
  const [caseId, setCaseId] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const attempt = useRef<{ reason: string; block: boolean; requestId: string } | null>(null);
  const count = textLength(reason.trim());
  const receipt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (caseId) receipt.current?.focus({ preventScroll: true });
  }, [caseId]);
  const report = useMutation(async (message: string, alsoBlock: boolean, requestId: string) => {
    try {
      return await api.reportConversation(id, message, alsoBlock, requestId);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status >= 500) setUncertain(true);
      else if (error.status !== 429) setUncertain(false);
      throw error;
    }
  });
  const submit = async () => {
    const message = reason.trim();
    if (!attempt.current || attempt.current.reason !== message || attempt.current.block !== block) {
      attempt.current = { reason: message, block, requestId: crypto.randomUUID() };
      setUncertain(false);
    }
    const result = await report.run(message, block, attempt.current.requestId);
    if (!result) return;
    setUncertain(false);
    if (result.blocked ?? block) onBlock();
    setCaseId(result.id);
  };
  return <Modal open className="p-chat-report" dismissible={!report.pending} onClose={onClose} title={caseId ? 'Жалоба отправлена' : 'Пожаловаться на диалог'}
    footer={caseId ? <Button onClick={onClose}>Готово</Button> : <Button onClick={() => void submit()} disabled={count === 0 || count > 300} loading={report.pending}>Отправить жалобу</Button>}>
    {caseId ? <div ref={receipt} tabIndex={-1} className="p-report-receipt">
      <span className="p-report-token" aria-hidden="true"><Icon name="check" size={20} /></span>
      <p className="cap">Сохраните номер обращения. Результат появится в уведомлениях.</p><b>{caseId}</b>
    </div> : <>
      <TextArea label="Причина жалобы" value={reason} onChange={(e) => { setReason(e.target.value); report.reset(); setUncertain(false); }} disabled={report.pending}
        hint="Не добавляйте личные данные." error={count > 300 ? 'Сократите текст до 300 символов.' : undefined} />
      <p className={`p-report-counter sm ${count > 300 ? 'over' : 'muted'}`}>{count} из 300 символов</p>
      {!alreadyBlocked && <fieldset className="p-report-choice" disabled={report.pending}><Checkbox checked={block} onChange={value=>{setBlock(value);report.reset();setUncertain(false);}}>Также заблокировать отправку сообщений в этом диалоге</Checkbox></fieldset>}
      <FormError error={report.error} />
      {uncertain&&<p className="muted sm">Ответ не подтверждён. Повторите эту же жалобу здесь, чтобы получить её номер без дубликата.</p>}
    </>}
  </Modal>;
}
