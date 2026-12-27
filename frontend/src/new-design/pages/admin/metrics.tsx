import { moscowDateTime } from '../../lib/format';
import { useRef } from 'react';
import type { AdminMetrics } from '../../api/types';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, IconButton, Note, PageHeader, QueryView, Section } from '../../ui';

import { MetricStrip } from '../shared/workspace-records';

function LessonPeriod({ period }: { period: AdminMetrics['lessonWindow'] }) {
  // Rolling deployment: an older HTTP server does not yet send the bounds.
  if (!period) return <>Интервал: 30 дней до и после расчёта.</>;
  return <>Период: с <time dateTime={period.from}>{moscowDateTime.format(new Date(period.from))}</time> по <time dateTime={period.to}>{moscowDateTime.format(new Date(period.to))}</time> (МСК).</>;
}


/** Простые метрики из базы: сколько чего есть. Деньги и оценки знаний сюда не попадают. */
export default function MetricsPage() {
  const support=useQuery(api.previewSupportAccess?'support-permission':null,()=>api.previewSupportAccess!());
  const metrics = useQuery('admin-metrics', async () => ({snapshot:await api.adminMetrics(), updatedAt:new Date().toISOString()}));
  const title = useRef<HTMLHeadingElement>(null);
  const updatedAt=metrics.data?.updatedAt;
  const retry = () => {
    // The error and its button are removed while loading. Keep keyboard focus in this section.
    title.current?.focus();
    metrics.reload();
  };
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading admin-metrics-heading" title="Метрики" titleRef={title} actions={<>{support.data&&!support.error&&<Button to="/admin/subscriptions" variant="line">Поддержка подписок</Button>}<IconButton label="Обновить метрики" icon="repeat" disabled={metrics.loading} onClick={retry}/></>} />
      {updatedAt && <output className="admin-queue-summary">{metrics.loading?'Обновляем метрики…':<>Последнее чтение: <time dateTime={updatedAt}>{moscowDateTime.format(new Date(updatedAt))}</time> МСК</>}</output>}
      {support.error && ![401, 403, 404].includes(support.status ?? 0) && (
        <Note tone="bad" action={<Button variant="line" size="s" onClick={support.reload}>Повторить</Button>}>
          Не удалось проверить доступ к поддержке подписок.
        </Note>
      )}
      <QueryView query={{ ...metrics, reload: retry }}>
        {({snapshot:m}) => (
          <div className="admin-metric-grid">
            <Section title="Люди" reveal={false}><MetricStrip entries={[[m.users.students, 'учеников'], [m.users.tutors, 'репетиторов'], [m.tutors.published, 'анкет опубликовано'], [m.tutors.readyNow, 'готовы помочь сейчас']]} /></Section>
            <Section title="Занятия" lead={<LessonPeriod period={m.lessonWindow} />} reveal={false}><MetricStrip entries={[[m.lessons.completed, 'завершено'], [m.lessons.confirmed, 'подтверждено'], [m.lessons.pending, 'ждут ответа'], [m.lessons.cancelled, 'отменено']]} /></Section>
            <Section title="Заявки и помощник" reveal={false}><MetricStrip entries={[[m.requests.open, 'открытых заявок'], [m.assistant.threads, 'разговоров с помощником'], [m.assistant.withMatches, 'с готовым подбором']]} /></Section>
            <Section title="Учебная история" reveal={false}><MetricStrip entries={[[m.learning.records, 'итогов занятий'], [m.learning.tasks.assigned + m.learning.tasks.revision, 'заданий ждут ответа'], [m.learning.tasks.checked, 'заданий проверено'], [m.learning.activeShares, 'открытых доступов']]} /></Section>
            <p className="admin-metric-note">Это количество действий в сервисе. Оно не показывает, выросли ли знания учеников.</p>
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
