import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { Button, Note } from '../../ui';

/** A lesson stays "disputed" even after resolution. Only the dispute knows whether a reply is due. */
export function LessonDispute({ id, role }: { id: string; role: 'student' | 'tutor' }) {
  const { data } = useQuery(`dispute-${id}`, () => api.getDispute(id));
  const tutor = role === 'tutor';
  const replyDue = tutor && data?.status === 'open';
  const resolved = data?.status === 'resolved_refund' || data?.status === 'resolved_paid';
  const href = `${tutor ? '/tutor' : '/me'}/disputes/${id}`;
  // Keep the link usable even if the status request failed.
  let text = 'По этому уроку есть обращение в поддержку.';
  if (replyDue) text = 'Ученик сообщил о проблеме с этим уроком. Ответьте поддержке.';
  else if (data?.status === 'tutor_replied') text = 'Репетитор ответил. Поддержка рассматривает обращение.';
  else if (resolved) text = data.status === 'resolved_refund' ? 'Спор решён в пользу ученика.' : 'Спор решён в пользу репетитора.';
  return (
    <Note tone={replyDue ? 'bad' : 'plain'} icon="flag"
      action={<Button size="s" variant={replyDue ? 'primary' : 'line'} to={href}>Открыть спор</Button>}>
      {text}
    </Note>
  );
}
