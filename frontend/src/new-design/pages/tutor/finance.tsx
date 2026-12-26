import './tutor-workspace.css';
import {DialogSummary} from './profile-stats';
import { PreviewCheckout } from '../shared/preview-checkout';
import {useState} from 'react';
import {useChoiceLens} from '../../ui/choice-lens';
import './recruiting-mode.css';
import '../shared/workspace-records.css';
import { api, ApiError } from '../../api';
import type { ProAction, ProState } from '../../api/types';
import { useMutation, useQuery } from '../../api/hooks';
import { isLinkOnlyPlacement } from '../../lib/placement-visibility';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, FormError, PageHeader, QueryView, Status, TextField } from '../../ui';

export default function PlacementPage() {
  const placement = useQuery('placement', () => api.getPlacement());

  return (
    <AppLayout role="tutor">
      <PageHeader title="Размещение" />
      <div className="p-tutor-finance-workspace">
      <Card className="p-tutor-placement">
        <div className="wr-placement-head">
          <h2 className="trk-cardtitle">Анкета в каталоге</h2>
          <QueryView query={placement}>
            {(current) => (
              <div>
                <Status tone={current.visible ? 'ok' : 'neutral'}>
                  {current.visible ? 'Видна ученикам' : isLinkOnlyPlacement(current) ? 'Доступна по ссылке' : 'Не видна ученикам'}
                </Status>
              </div>
            )}
          </QueryView>
        </div>
          <p className="wr-placement-copy">Сейчас размещение бесплатно для всех. Продление и карта не нужны.</p>
          <Button variant="line" to="/tutor/profile">Моя анкета</Button>
        {!placement.error && placement.data?.pro && !placement.data.published && (
          <Button variant="line" to="/account/subscription?product=pro">Доступ и история заказов</Button>
        )}
      </Card>
      {!placement.error && placement.data?.pro && placement.data.published && <ProPanel pro={placement.data.pro} refreshing={placement.loading} reload={placement.reload} />}
      <Card className="p-tutor-payment">
        <h2 className="trk-cardtitle">Оплата занятий</h2>
        <p className="wr-placement-copy">Ученик платит вам напрямую. TopRepet не принимает оплату за уроки и не берёт комиссию.</p>
        <Button variant="line" to="/help">Помощь</Button>
      </Card>
      </div>
    </AppLayout>
  );
}

const date = (value: string) => new Date(value).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });
const modes = [['catalog', 'Каталог', 'В каталоге'], ['link', 'По ссылке', 'По ссылке'], ['closed', 'Закрыт', 'Набор закрыт']] as const;
const modeCopy: Record<ProState['visibility'],string> = {
  catalog:'При включенном показе анкета видна в каталоге. Доступны новые записи и сообщения.',
  link:'При включенном показе анкету видят по ссылке. Написать могут получатели откликов и прежние собеседники.',
  closed:'Новые записи и отклики недоступны. Срок Pro продолжает идти.',
};

function ProPanel({ pro, refreshing, reload }: { pro: ProState; refreshing: boolean; reload: () => void }) {
  const [returnDraft,setReturnDraft] = useState<{revision:number; value:string} | null>(null);
  const returnOn = returnDraft?.revision===pro.revision ? returnDraft.value : pro.returnOn ?? '';
  const setReturnOn = (value:string)=>setReturnDraft({revision:pro.revision,value});
  const lens = useChoiceLens(pro.visibility,true,'adaptive');
  const change = useMutation(async (action: ProAction, selected?:string|null) => {
    if (!api.changePro) return;
    try {
      await api.changePro(action, pro.revision, pro.price, selected);
    } catch (error) {
      // The reminder can be changed or recruiting reopened in another tab.
      // Refresh what is actually saved, but never replay the user's mutation.
      if (action === 'returnDate' && error instanceof ApiError && error.status === 409) {
        reload();
        throw new ApiError('Настройки набора изменились. Проверьте текущий режим и дату напоминания.', 409);
      }
      throw error;
    }
    reload();
  });
  const locked=change.pending || refreshing;
  return <>
    <Card>
      <div className="trk-form">
        <h2 className="trk-cardtitle">Набор учеников</h2>
        <fieldset className="p-recruiting-fieldset" aria-label="Режим набора учеников" aria-busy={locked}>
          <div className="p-recruiting-switch trk-optic-choices" {...lens.host}>
            {lens.indicator}
            {modes.map(([key, label, accessible]) => <button key={key} type="button" data-choice={key}
              aria-label={accessible} aria-pressed={key === pro.visibility} disabled={locked}
              onClick={() => {if(key!==pro.visibility && !locked) void change.run(key);}}>{label}</button>)}
          </div>
        </fieldset>
        <p className="wr-placement-copy" aria-live="polite">{modeCopy[pro.visibility]}</p>
        {pro.visibility === 'closed' && <>
          <TextField label="Напомнить о наборе (МСК)" type="date" value={returnOn} onChange={e=>setReturnOn(e.target.value)} />
          <div className="trk-actions">
            <Button size="s" variant="line" disabled={locked || !returnOn || returnOn === pro.returnOn}
              onClick={()=>void change.run('returnDate', returnOn)}>Сохранить дату</Button>
            {pro.returnOn && <Button size="s" variant="line" disabled={locked}
              onClick={()=>void change.run('returnDate', null)}>Не напоминать</Button>}
          </div>
          {pro.returnContext && <section aria-label="Возврат к набору">
            <p>Заявок в вашей ленте: {pro.returnContext.openRequests}. Осталось дней Pro: {pro.returnContext.proDaysLeft}.</p>
            <p>{pro.returnContext.published ? 'Анкета одобрена.' : 'Анкета ещё не одобрена.'} Проверьте цену и расписание перед открытием набора.</p>
            <Button size="s" variant="line" to="/tutor/profile">Проверить анкету</Button>
          </section>}
        </>}
        {change.error && <FormError error={change.error} />}
      </div>
    </Card>
    {pro.conversations30d&&<DialogSummary stats={{conversations30d:pro.conversations30d,profileHistory:pro.profileHistory}}/>}
    <Card>
      <div className="trk-form">
        <h2 className="trk-cardtitle">Pro · {pro.price} ₽ за 30 дней</h2>
        <p className="wr-placement-copy">Приоритет в каталоге, отклики на заявки, подробная статистика и помощник преподавателя. На стенде материалы готовятся по локальным шаблонам. Без автопродления и гарантии обращений.</p>
        {pro.tier === 'paid' && pro.paidUntil && <strong>Оплаченный приоритет до {date(pro.paidUntil)}</strong>}
        {pro.trialUntil && new Date(pro.trialUntil) > new Date() && <p>Пробный доступ {pro.tier === 'paid' ? 'возобновится после оплаченного срока и продлится ' : ''}до {date(pro.trialUntil)}</p>}
        {pro.salesOpen !== false && !pro.trialUntil && pro.tier === 'free' && <Button disabled={locked} onClick={() => void change.run('trial')}>Активировать Pro бесплатно на 30 дней</Button>}
        <p className="wr-placement-copy">Тестовый стенд. Деньги не списываются. Остаток пробного периода сохраняется.</p>
        <Button variant="line" to="/account/subscription">Доступ и история заказов</Button>
        {api.previewOrder && <PreviewCheckout product="pro" price={pro.price} onConfirmed={reload} salesOpen={pro.salesOpen} />}
        {pro.receipt && <output>Тестовый чек № {pro.receipt.id} · {pro.receipt.amount} ₽ · Pro до {date(pro.receipt.endsAt)}</output>}
      </div>
    </Card>
  </>;
}
