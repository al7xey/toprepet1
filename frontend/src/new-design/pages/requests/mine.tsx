import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '../../api/session';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { usePolling } from '../../lib/usePolling';
import { Button, Card, EmptyState, FormError, IconButton, LoadingList, PageHeader, QueryView, SelectField, Tabs, useToast } from '../../ui';
import { RequestCard } from './parts';

import type {StudyRequest} from '../../api/types';

type Scope = 'active' | 'closed';
const isCurrent = (status: StudyRequest['status']) => status === 'open' || status === 'paused';

/** Мои заявки: активные и закрытые. */
export default function MyRequestsPage() {
  const [params, setParams] = useSearchParams();
  const scope = params.get('status') === 'closed' ? 'closed' : 'active';
  const requests = useQuery('my-requests', () => api.listMyRequests());
  const { user } = useSession();
  const toast = useToast();
  // Only multi-request accounts need this control. It belongs in the
  // request workspace, not mixed into personal training or subscription sales.
  const listData = [401,403,404].includes(requests.status ?? 0) ? undefined : requests.data;
  const multiple = (listData ?? []).filter(r => isCurrent(r.status)).length > 1;
  const preference = useQuery(user && api.practice && multiple ? 'request-choice-' + user.id : null, () => api.practice!());
  const plan = [401,403,404].includes(preference.status ?? 0) ? undefined : preference.data;
  const change = useMutation((id: string, revision: number) => api.practice!({ action: 'prefer', request: id, revision }));
  const refreshBusy = useRef(requests.loading || preference.loading);
  const choosing = useRef(false);
  const choiceFocused = useRef(false);
  const loading = requests.loading || preference.loading;
  useEffect(() => { refreshBusy.current = loading; }, [loading]);
  // New responses and the existing Plus cutoff are server-time facts. Keep
  // this open workspace current without interrupting an explicit choice or
  // retry, and without making any writes on a timer.
  usePolling(() => {
    if (!user || !listData || loading || requests.error || preference.error || change.pending || change.error ||
        refreshBusy.current || choosing.current || choiceFocused.current) return;
    refreshBusy.current = true;
    requests.reload();
    if (multiple) preference.reload();
  }, 60_000);
  const choose = async (id: string) => {
    if (!plan || !plan.requests.some(r => r.id === id) || loading || requests.error || preference.error ||
        change.pending || change.error || refreshBusy.current || choosing.current) return;
    choosing.current = true;
    try {
      const updated = await change.run(id, plan.revision);
      if (!updated) return;
      preference.setData(updated);
      if (document.visibilityState === 'visible') {
        refreshBusy.current = true;
        requests.reload();
      }
      toast(updated.active ? 'Выбор на окончание Plus сохранён' : 'Активная заявка изменена');
    } finally { choosing.current = false; }
  };
  const retryChoice = () => { change.reset(); preference.reload(); requests.reload(); };
  // Only the loaded, empty active list supplies its own way to create a request.
  const showEmptyAction = scope === 'active' && !requests.error && listData?.some(r => isCurrent(r.status)) === false;
  return (
    <AppLayout role="student">
      <PageHeader title="Мои заявки" actions={!showEmptyAction && <span className="trh-mb-only"><IconButton icon="plus" label="Новая заявка" to="/me/requests/new" className="trk-addbtn" /></span>} />
      {scope === 'active' && multiple && (preference.loading || preference.error || change.error || (plan && plan.requests.length > 1)) && (
        <Card pad="sm" as="section" aria-label="Выбор активной заявки">
          <div className="trk-form">
            {preference.loading &&
              <output className="muted sm">Загружаем выбор заявки…</output>}
            {plan && plan.requests.length > 1 && <SelectField
              label={plan.active ? 'Какую заявку оставить после окончания Plus?' : 'Активная заявка'}
              value={plan.requests.some(r => r.id === plan.preferred) ? plan.preferred : plan.requests[0].id}
              options={plan.requests.map(r => ({ value: r.id, label: r.label }))}
              disabled={change.pending || requests.loading || !!requests.error || preference.loading || !!preference.error || !!change.error}
              hint={plan.active ? undefined : 'Остальные заявки приостановлены. Их отклики сохранены.'}
              onFocus={()=>{choiceFocused.current=true;}} onBlur={()=>{choiceFocused.current=false;}}
              onChange={event => {choiceFocused.current=false;void choose(event.target.value);}} />}
            {(preference.error || change.error) && <>
              <FormError error={preference.error || change.error} />
              <Button variant="line" onClick={retryChoice}>Обновить выбор</Button>
            </>}
          </div>
        </Card>
      )}
      <div className="trk-tabs-row">
        <Tabs<Scope> items={[{ value: 'active', label: 'Текущие' }, { value: 'closed', label: 'Закрытые' }]} value={scope} onChange={(value) => setParams(value === 'closed' ? { status: value } : {}, { replace: true })} />
        {!showEmptyAction && <Button to="/me/requests/new" className="trh-dk-only">Новая заявка</Button>}
      </div>
      <QueryView
        query={{...requests,data:listData}}
        loading={<LoadingList rows={2} height={200} />}
        empty={(all) => {
          const list = all.filter((r) => (scope === 'active') === isCurrent(r.status));
          return list.length ? null : (scope === 'active'
            ? <EmptyState icon="list" title="Текущих заявок нет" text="Опишите задачу, чтобы репетиторы могли предложить цену и время." actions={<Button to="/me/requests/new" size="lg">Создать заявку</Button>} />
            : <EmptyState icon="list" title="Закрытых заявок нет" text="Здесь появятся заявки, по которым вы записались, и закрытые." />);
        }}
      >
        {(all) => (
          <div className="trk-list">
            {all.filter((r) => (scope === 'active') === isCurrent(r.status)).map((r) => (
              <RequestCard key={r.id} request={r} own actions={<Button size="s" to={`/me/requests/${r.id}`}>{r.responsesCount > 0 ? 'Отклики' : 'Открыть заявку'}</Button>} />
            ))}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
