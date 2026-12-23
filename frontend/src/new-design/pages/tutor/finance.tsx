import { PreviewCheckout } from '../shared/preview-checkout';
import {useState} from 'react';
import '../shared/workspace-records.css';
import { api } from '../../api';
import type { ProAction, ProState } from '../../api/types';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, FormError, PageHeader, QueryView, Status } from '../../ui';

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
      {!placement.error && placement.data?.pro && placement.data.published && <ProPanel key={placement.data.pro.visibility} pro={placement.data.pro} reload={placement.reload} />}
      <Card>
        <h2 className="trk-cardtitle">Оплата занятий</h2>
        <p className="wr-placement-copy">Ученик платит вам напрямую. TopRepet не принимает оплату за уроки и не берёт комиссию.</p>
        <Button variant="line" to="/help">Помощь</Button>
      </Card>
    </AppLayout>
  );
}

const date = (value: string) => new Date(value).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });
const modes = [['catalog', 'В каталоге'], ['link', 'По ссылке'], ['closed', 'Набор закрыт']] as const;

function ProPanel({ pro, reload }: { pro: ProState; reload: () => void }) {
  const [returnOn,setReturnOn] = useState(pro.returnOn ?? '');
  const change = useMutation(async (action: ProAction, selected?:string|null) => {
    if (!api.changePro) return;
    await api.changePro(action, pro.revision, pro.price, selected);
    reload();
  });
  return <>
    {pro.conversations30d&&<Card>
      <section aria-label="Диалоги за 30 дней">
        <h2 className="trk-cardtitle">{pro.profileHistory?.fullMonth === false && !pro.conversations30d.newDialogs ? 'Новая анкета: диалогов пока нет' : 'Новые диалоги за 30 дней: '+pro.conversations30d.newDialogs}</h2>
        {pro.profileHistory?.fullMonth===false && <p>Анкета создана {new Date(pro.profileHistory.createdAt).toLocaleDateString('ru-RU')}. Полных 30 дней истории ещё нет.</p>}
        {pro.conversations30d.observedForDay?
          <p>Ответили за сутки: {pro.conversations30d.answeredInDay} из {pro.conversations30d.observedForDay}</p>:
          <p>Пока нет диалогов, по которым прошли полные сутки.</p>}
      </section>
    </Card>}
    <Card>
      <div className="trk-form">
        <h2 className="trk-cardtitle">Набор учеников</h2>
        <div className="trk-actions">
          {modes.map(([key, label]) => <Button key={key} size="s" variant={key === pro.visibility ? undefined : 'line'}
            aria-pressed={key === pro.visibility} disabled={change.pending || key === pro.visibility}
            onClick={() => void change.run(key)}>{label}</Button>)}
        </div>
        {pro.visibility === 'closed' && <>
          <label className="trk-field">Напомнить о наборе (МСК)
            <input type="date" value={returnOn} onChange={e=>setReturnOn(e.target.value)} />
          </label>
          <div className="trk-actions">
            <Button size="s" variant="line" disabled={change.pending || !returnOn || returnOn === pro.returnOn}
              onClick={()=>void change.run('returnDate', returnOn)}>Сохранить дату</Button>
            {pro.returnOn && <Button size="s" variant="line" disabled={change.pending}
              onClick={()=>{setReturnOn(''); void change.run('returnDate', null);}}>Не напоминать</Button>}
          </div>
          {pro.returnContext && <section aria-label="Возврат к набору">
            <p>Заявок в вашей ленте: {pro.returnContext.openRequests}. Осталось дней Pro: {pro.returnContext.proDaysLeft}.</p>
            <p>{pro.returnContext.published ? 'Анкета одобрена.' : 'Анкета ещё не одобрена.'} Проверьте цену и расписание перед открытием набора.</p>
            <Button size="s" variant="line" to="/tutor/profile">Проверить анкету</Button>
          </section>}
        </>}
        <p className="wr-placement-copy">По ссылке анкету видит любой, а написать могут получатели откликов и прежние собеседники. Закрытый набор останавливает новые записи и отклики. Срок Pro продолжает идти.</p>
        {change.error && <FormError error={change.error} />}
      </div>
    </Card>
    <Card>
      <div className="trk-form">
        <h2 className="trk-cardtitle">Pro · {pro.price} ₽ за 30 дней</h2>
        <p className="wr-placement-copy">Приоритет в каталоге и отклики на заявки. Без автопродления и гарантии обращений.</p>
        {pro.tier === 'paid' && pro.paidUntil && <strong>Оплаченный приоритет до {date(pro.paidUntil)}</strong>}
        {pro.trialUntil && new Date(pro.trialUntil) > new Date() && <p>Пробный доступ {pro.tier === 'paid' ? 'возобновится после оплаченного срока и продлится ' : ''}до {date(pro.trialUntil)}</p>}
        {pro.salesOpen !== false && !pro.trialUntil && pro.tier === 'free' && <Button disabled={change.pending} onClick={() => void change.run('trial')}>Активировать Pro бесплатно на 30 дней</Button>}
        <p className="wr-placement-copy">Тестовый стенд. Деньги не списываются. Остаток пробного периода сохраняется.</p>
        <Button variant="line" to="/account/subscription">Доступ и история заказов</Button>
        {api.previewOrder && <PreviewCheckout product="pro" price={pro.price} onConfirmed={reload} salesOpen={pro.salesOpen} />}
        {pro.receipt && <output>Тестовый чек № {pro.receipt.id} · {pro.receipt.amount} ₽ · Pro до {date(pro.receipt.endsAt)}</output>}
      </div>
    </Card>
  </>;
}
