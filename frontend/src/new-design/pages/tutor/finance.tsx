import '../shared/workspace-records.css';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, PageHeader, QueryView, Status } from '../../ui';

export default function PlacementPage() {
  const placement = useQuery('placement', () => api.getPlacement());

  return (
    <AppLayout role="tutor" narrow>
      <PageHeader title="Размещение" />
      <Card>
        <div className="wr-placement-head">
          <h2 className="trk-cardtitle">Анкета в каталоге</h2>
          <QueryView query={placement}>
            {({ visible }) => (
              <div>
                <Status tone={visible ? 'ok' : 'neutral'}>
                  {visible ? 'Видна ученикам' : 'Не видна ученикам'}
                </Status>
              </div>
            )}
          </QueryView>
        </div>
          <p className="wr-placement-copy">Сейчас размещение бесплатно для всех. Продлевать анкету и привязывать карту не нужно.</p>
          <Button variant="line" to="/tutor/profile">Моя анкета</Button>
      </Card>
      <Card>
        <h2 className="trk-cardtitle">Оплата занятий</h2>
        <p className="wr-placement-copy">Ученик платит вам напрямую. TopRepet не принимает оплату за уроки и не берёт комиссию.</p>
        <Button variant="line" to="/help">Помощь</Button>
      </Card>
    </AppLayout>
  );
}
