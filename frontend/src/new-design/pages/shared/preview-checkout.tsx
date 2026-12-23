import { useRef } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { PreviewOrder } from '../../api/types';
import { Button, FormError } from '../../ui';

export function PreviewCheckout({ product, price, onConfirmed }: {
  product: 'plus' | 'pro'; price: number; onConfirmed: () => void;
}) {
  const order = useQuery('local-checkout-' + product, () => api.previewOrder!(product));
  const key = useRef<string | null>(null);
  const change = useMutation(async (action: string) => {
    if (action === 'open') key.current ??= crypto.randomUUID();
    const data = await api.previewOrder!(product, {
      action, key: key.current, order: order.data?.id, amount: price, currency: 'RUB',
    });
    if (!data) throw new Error('Не удалось получить заказ');
    order.setData(data);
    if (data.status !== 'pending') key.current = null;
    if (action === 'confirm' && data.status === 'confirmed') onConfirmed();
  });
  if (order.error) return <Button variant="line" onClick={order.reload}>Повторить загрузку заказа</Button>;
  if (order.loading && !order.data) return <output>Загружаем тестовый заказ…</output>;
  const current: PreviewOrder | null | undefined = order.data;
  const act = (action: string) => () => void change.run(action);
  return <section className="trk-form" aria-label="Заказ на тестовом стенде">
    {current?.status === 'pending' && <>
      <output>Заказ ожидает подтверждения. Доступ пока не изменился.</output>
      <div className="trk-actions"><Button disabled={change.pending} onClick={act('confirm')}>Подтвердить тестовую покупку</Button>
        <Button variant="line" disabled={change.pending} onClick={act('cancel')}>Отменить заказ</Button></div>
    </>}
    {current?.status === 'confirmed' && <>
      <output>Тестовый заказ подтверждён · {current.amount} ₽</output>
      {current.receiptStatus === 'failed' && <p>Тестовый чек не доставлен. Повтор не продлевает срок и не создаёт покупку.</p>}
      {current.receiptStatus === 'delivered' ? <output>Тестовый чек доставлен · № {current.receipt}</output> :
        <div className="trk-actions"><Button variant="line" disabled={change.pending} onClick={act('receipt-retry')}>{current.receiptStatus === 'failed' ? 'Повторить доставку чека' : 'Доставить тестовый чек'}</Button>
          {current.receiptStatus === 'pending' && <Button variant="line" disabled={change.pending} onClick={act('receipt-failure')}>Проверить сбой доставки</Button>}</div>}
    </>}
    {current?.status === 'cancelled' && <output>Тестовый заказ отменён. Доступ не изменился.</output>}
    {current?.status !== 'pending' && (!current || current.status !== 'confirmed' || current.receiptStatus === 'delivered') &&
      <Button variant="line" disabled={change.pending} onClick={act('open')}>Тестовая покупка · {price} ₽</Button>}
    {change.error && <FormError error={change.error} />}
  </section>;
}
