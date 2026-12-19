import { useRef } from 'react';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Note, PageHeader, QueryView, Section } from '../../ui';

import { MetricStrip } from '../shared/workspace-records';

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
            <Section title="Люди" reveal={false}><MetricStrip entries={[[m.users.students, 'учеников'], [m.users.tutors, 'репетиторов'], [m.tutors.published, 'анкет опубликовано'], [m.tutors.readyNow, 'готовы помочь сейчас']]} /></Section>
            <Section title="Занятия за 30 дней назад и вперёд" reveal={false}><MetricStrip entries={[[m.lessons.completed, 'завершено'], [m.lessons.confirmed, 'подтверждено'], [m.lessons.pending, 'ждут ответа'], [m.lessons.cancelled, 'отменено']]} /></Section>
            <Section title="Заявки и помощник" reveal={false}><MetricStrip entries={[[m.requests.open, 'открытых заявок'], [m.assistant.threads, 'разговоров с помощником'], [m.assistant.withMatches, 'с готовым подбором']]} /></Section>
            <Section title="Учебная история" reveal={false}><MetricStrip entries={[[m.learning.records, 'итогов занятий'], [m.learning.tasks.assigned + m.learning.tasks.revision, 'заданий ждут ответа'], [m.learning.tasks.checked, 'заданий проверено'], [m.learning.activeShares, 'открытых доступов']]} /></Section>
            <Note tone="plain" icon="info">Это количество действий в сервисе. Оно не показывает, выросли ли знания учеников.</Note>
          </>
        )}
      </QueryView>
    </AppLayout>
  );
}
