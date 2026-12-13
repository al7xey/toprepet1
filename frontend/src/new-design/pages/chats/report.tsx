import { useState } from 'react';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { Button, Checkbox, FormError, Modal, TextArea } from '../../ui';

export function ChatReportDialog({ id, alreadyBlocked, onClose, onBlock }: { id: string; alreadyBlocked: boolean; onClose: () => void; onBlock: () => void }) {
  const [reason, setReason] = useState('');
  const [block, setBlock] = useState(false);
  const [caseId, setCaseId] = useState('');
  const report = useMutation((message: string, alsoBlock: boolean) => api.reportConversation(id, message, alsoBlock));
  const submit = async () => {
    const result = await report.run(reason.trim(), block);
    if (!result) return;
    if (block) onBlock();
    setCaseId(result.id);
  };
  return <Modal open onClose={() => { if (!report.pending) onClose(); }} title={caseId ? 'Жалоба отправлена' : 'Пожаловаться на диалог'}
    footer={caseId ? <Button onClick={onClose}>Готово</Button> : <Button onClick={() => void submit()} disabled={!reason.trim() || Array.from(reason.trim()).length > 300} loading={report.pending}>Отправить жалобу</Button>}>
    {caseId ? <p className="cap">Сохраните номер обращения <b>{caseId}</b>. Результат появится в уведомлениях.</p> : <>
      <TextArea label="Причина жалобы" value={reason} onChange={(e) => setReason(e.target.value)} disabled={report.pending}
        hint={`${Array.from(reason.trim()).length} из 300 символов. Не добавляйте личные данные.`} />
      {!alreadyBlocked && <Checkbox checked={block} onChange={(next) => { if (!report.pending) setBlock(next); }}>Также заблокировать отправку сообщений в этом диалоге</Checkbox>}
      <FormError error={report.error} />
    </>}
  </Modal>;
}
