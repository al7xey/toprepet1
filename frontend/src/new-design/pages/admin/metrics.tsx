import { useRef } from 'react';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Note, PageHeader, QueryView, Section } from '../../ui';

function Stat({ value, label }: { value: number; label: string }) {
  return <div><b>{value}</b><span>{label}</span></div>;
}

/** Простые метрики из базы: сколько чего есть. Деньги и оценки знаний сюда не попадают. */
export default function MetricsPage() {
  const metrics = useQuery('admin-metrics', () => api.adminMetrics());
  const title = useRef<HTMLHeadingElement>(null);
  const retry = () => {
    // The error and its button are removed while loading. Keep keyboard focus in this section.
    title.current?.focus();
    metrics.reload();
  };
  return (
    <AppLayout role="admin">
      <PageHeader title="Метрики" titleRef={title} />
      <QueryView query={{ ...metrics, reload: retry }}>
        {(m) => (
          <>
            <Section title="Люди" reveal={false}><div className="lh-stats"><Stat value={m.users.students} label="учеников" /><Stat value={m.users.tutors} label="репетиторов" /><Stat value={m.tutors.published} label="анкет опубликовано" /><Stat value={m.tutors.readyNow} label="готовы помочь сейчас" /></div></Section>
            <Section title="Занятия за 30 дней назад и вперёд" reveal={false}><div className="lh-stats"><Stat value={m.lessons.completed} label="завершено" /><Stat value={m.lessons.confirmed} label="подтверждено" /><Stat value={m.lessons.pending} label="ждут ответа" /><Stat value={m.lessons.cancelled} label="отменено" /></div></Section>
            <Section title="Заявки и помощник" reveal={false}><div className="lh-stats"><Stat value={m.requests.open} label="открытых заявок" /><Stat value={m.assistant.threads} label="разговоров с помощником" /><Stat value={m.assistant.withMatches} label="с готовым подбором" /></div></Section>
            <Section title="Учебная история" reveal={false}><div className="lh-stats"><Stat value={m.learning.records} label="итогов занятий" /><Stat value={m.learning.tasks.assigned + m.learning.tasks.revision} label="заданий ждут ответа" /><Stat value={m.learning.tasks.checked} label="заданий проверено" /><Stat value={m.learning.activeShares} label="открытых доступов" /></div></Section>
            <Note tone="plain" icon="info">Это количество действий в сервисе. Оно не показывает, выросли ли знания учеников.</Note>
          </>
        )}
      </QueryView>
    </AppLayout>
  );
}
