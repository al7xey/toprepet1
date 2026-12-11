import { useEffect } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { rub } from '../../lib/format';
import { Button, Card, FormError, PageHeader, QueryView, Status } from '../../ui';

const date = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeStyle: 'short',
});

export default function PaymentInformation() {
  const placement = useQuery('placement', () => api.getPlacement());
  const { reload, data } = placement;
  const checkout = useMutation(async (decision?: { id: string; status: 'confirmed' | 'cancelled' }) => {
    const next = decision
      ? await api.finishMockPlacement(decision.id, decision.status)
      : await api.startMockPlacement();
    placement.setData(next);
  });

  useEffect(() => {
    // Background tabs can suspend timers. Revalidate on focus as well.
    window.addEventListener('focus', reload);
    const remaining = data?.endsAt ? Date.parse(data.endsAt) - Date.now() : 0;
    const timer = remaining > 0 && data?.visible
      ? window.setTimeout(reload, Math.min(remaining + 100, 2_147_483_647))
      : undefined;
    return () => {
      window.removeEventListener('focus', reload);
      window.clearTimeout(timer);
    };
  }, [data, reload]);

  return (
    <AppLayout role="tutor" narrow>
      <PageHeader title="Оплата и размещение" />
      <QueryView query={placement}>
        {(p) => {
          const order = p.lastOrder;
          return (
            <Card>
              <div className="trk-form">
                <h2 className="trk-cardtitle">Анкета в каталоге</h2>
                <div>
                  <Status tone={p.visible ? 'ok' : 'neutral'}>
                    {p.visible ? 'Видна ученикам' : 'Не видна ученикам'}
                  </Status>
                </div>
                {!p.published ? (
                  <p>Для показа нужна опубликованная анкета.</p>
                ) : p.endsAt ? (
                  <p>
                    {!p.visible ? 'Размещение закончилось ' : p.endsAt === p.trialEndsAt ? 'Бесплатно до ' : 'Размещение продлено до '}
                    <strong>{date.format(new Date(p.endsAt))}</strong>. Время на вашем устройстве.
                  </p>
                ) : <p>Срок размещения пока не установлен.</p>}
                <p className="muted">Когда срок закончится, анкета исчезнет из каталога. Старые чаты останутся доступны.</p>
                {p.mockPriceRub !== null && (
                  <>
                    <h3 className="trk-cardtitle">Тестовое продление</h3>
                    <p>1 месяц за {rub(order?.status === 'pending' ? order.amountRub : p.mockPriceRub)}. Деньги не спишутся.</p>
                    {order?.status === 'pending' ? (
                      <>
                        <Button disabled={checkout.pending} onClick={() => checkout.run({ id: order.id, status: 'confirmed' })}>Подтвердить тестовый платёж</Button>
                        <Button disabled={checkout.pending} variant="line" onClick={() => checkout.run({ id: order.id, status: 'cancelled' })}>Отменить</Button>
                      </>
                    ) : (
                      <>
                        {order && <output>{order.status === 'confirmed' ? 'Тестовый платёж подтверждён.' : 'Тестовый платёж отменён.'}</output>}
                        <Button loading={checkout.pending} onClick={() => checkout.run()}>Продлить на месяц</Button>
                      </>
                    )}
                    <FormError error={checkout.error} />
                  </>
                )}
              </div>
            </Card>
          );
        }}
      </QueryView>
      <Card>
        <h2 className="trk-cardtitle">Оплата занятий</h2>
        <p>Ученик платит вам напрямую. TopRepet не принимает оплату за уроки и не берёт комиссию.</p>
        <Button variant="line" to="/help">Помощь</Button>
      </Card>
    </AppLayout>
  );
}
