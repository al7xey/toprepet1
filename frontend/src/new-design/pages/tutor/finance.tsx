import '../../ui/plan-material.css';
import {previewPrice} from '../../lib/product-terms';
import {bookingDayKey,moscowDateTime} from '../../lib/format';
import './tutor-workspace.css';
import {DialogSummary} from './profile-stats';
import { PreviewCheckout } from '../shared/preview-checkout';
import {useState} from 'react';
import {useNow} from '../../lib/useNow';
import {usePolling} from '../../lib/usePolling';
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
      <Card className="p-tutor-placement plan-surface plan-surface--free">
        <div className="wr-placement-head">
          <span className="plan-chip">Free</span>
          <h2 className="trk-cardtitle">Анкета в каталоге</h2>
          <QueryView query={{...placement,data:placement.error||placement.loading?undefined:placement.data}} loading={<output className="muted sm">Проверяем видимость…</output>}>
            {(current) => (
              <div>
                <Status tone={current.visible ? 'ok' : 'neutral'}>
                  {current.visible ? 'Видна ученикам' : isLinkOnlyPlacement(current) ? 'Доступна по ссылке' : 'Не видна ученикам'}
                </Status>
              </div>
            )}
          </QueryView>
        </div>
          <p className="wr-placement-copy">Бесплатное размещение · без карты и продления.</p>
          <Button variant="line" to="/tutor/profile">Моя анкета</Button>
        {!placement.error && placement.data?.pro && !placement.data.published && (
          <Button variant="line" to="/account/subscription?product=pro">Доступ и история заказов</Button>
        )}
      </Card>
      {api.mode==='mock' && !placement.loading && !placement.error && placement.data && !placement.data.pro && <Card className="p-tutor-plan-preview plan-surface plan-surface--pro">
        <div className="wr-placement-head"><span className="plan-chip">Pro</span><h2 className="trk-cardtitle">{previewPrice.pro} ₽ / 30 дней</h2></div>
        <p className="wr-placement-copy">Отклики на заявки со своей ценой, материалы и подробная статистика.</p>
        <Button size="s" variant="line" to="/pricing/#pricing-tutor">Сравнить тарифы</Button>
      </Card>}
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

const date = (value: string) => Number.isFinite(Date.parse(value)) ? moscowDateTime.format(new Date(value))+' МСК' : 'Дата уточняется';
const modes = [['catalog', 'Каталог', 'В каталоге'], ['link', 'По ссылке', 'По ссылке'], ['closed', 'Закрыт', 'Набор закрыт']] as const;
const modeCopy: Record<ProState['visibility'],string> = {
  catalog:'При включенном показе анкета видна в каталоге. Доступны новые записи и сообщения.',
  link:'При включенном показе анкету видят по ссылке. Написать могут получатели откликов и прежние собеседники.',
  closed:'Новые записи и отклики недоступны. Срок Pro продолжает идти.',
};

function ProPanel({ pro, refreshing, reload }: { pro: ProState; refreshing: boolean; reload: () => void }) {
  const [returnDraft,setReturnDraft] = useState<{revision:number; value:string} | null>(null);
  const returnOn = returnDraft?.value ?? pro.returnOn ?? '';
  const now=useNow();
  const tomorrow=bookingDayKey(new Date(now+86400000));
  const changedElsewhere=!!returnDraft && returnDraft.revision!==pro.revision && returnOn!==(pro.returnOn??'');
  const currentEnd=pro.tier==='paid'?pro.paidUntil:pro.tier==='trial'?pro.trialUntil:null;
  const expired=pro.tier!=='free' && (!currentEnd || !Number.isFinite(Date.parse(currentEnd)) || Date.parse(currentEnd)<=now);
  const invalidDate=Boolean(returnOn && returnOn<tomorrow && returnOn!==pro.returnOn);
  const setReturnOn = (value:string)=>setReturnDraft({revision:pro.revision,value});
  const lens = useChoiceLens(pro.visibility,true,'adaptive');
  const change = useMutation(async (action: ProAction, selected?:string|null) => {
    if (!api.changePro) return;
    try {
      await api.changePro(action, pro.revision, pro.price, selected);
    } catch (error) {
      // The reminder can be changed or recruiting reopened in another tab.
      // Refresh what is actually saved, but never replay the user's mutation.
      if (error instanceof ApiError && error.status === 409) {
        reload();
        throw new ApiError(action==='returnDate'?'Настройки набора изменились. Проверьте текущий режим и дату напоминания.':'Настройки изменились. Проверьте актуальный режим и доступ перед повторным действием.', 409);
      }
      if(!(error instanceof ApiError) || error.status===0 || error.status===408 || error.status>=500) {
        reload();
        throw new ApiError('Не удалось подтвердить изменение. Проверьте текущее состояние; действие не будет повторено автоматически.',0);
      }
      throw error;
    }
    if(action==='returnDate')setReturnDraft(null);
    reload();
  });
  const locked=change.pending || refreshing;
  usePolling(()=>{if(!locked && (!returnDraft || returnOn===(pro.returnOn??'') || expired))reload();},60_000);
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
          <TextField label="Напомнить о наборе (МСК)" type="date" disabled={locked} min={tomorrow} error={invalidDate ? 'Выберите будущую дату по Москве.' : undefined} value={returnOn} onChange={e=>setReturnOn(e.target.value)} />
          {changedElsewhere&&<div className="p-return-reconcile"><p className="muted sm">В другом окне изменились настройки. Ваша дата сохранена в поле, но перед отправкой нужно подтвердить ее еще раз.</p><Button size="s" variant="line" disabled={locked} onClick={()=>setReturnOn(returnOn)}>Использовать мою дату</Button><Button size="s" variant="line" disabled={locked} onClick={()=>setReturnDraft(null)}>Текущая дата</Button></div>}
          <div className="trk-actions">
            <Button size="s" variant="line" disabled={locked || changedElsewhere || invalidDate || !returnOn || returnOn === pro.returnOn}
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
    <Card className="p-tutor-plan-active plan-surface plan-surface--pro">
      <div className="trk-form">
        <div className="wr-placement-head"><span className="plan-chip">Pro</span><h2 className="trk-cardtitle">{expired||refreshing ? 'Проверяем доступ' : pro.tier==='free' ? `${pro.price} ₽ за 30 дней` : 'Ваш доступ'}</h2></div>
        <p className="wr-placement-copy">Приоритет в каталоге, отклики на заявки, подробная статистика и помощник преподавателя. На стенде материалы готовятся по локальным шаблонам. Без автопродления и гарантии обращений.</p>
        {expired&&!refreshing&&<p className="muted sm">Период доступа закончился или требует проверки.</p>}
        {expired&&!refreshing&&<Button variant="line" size="s" onClick={reload}>Обновить статус</Button>}
        {!expired&&!refreshing&&pro.tier === 'paid' && pro.paidUntil && <strong>Pro оплачен до {date(pro.paidUntil)}</strong>}
        {!expired&&!refreshing&&pro.trialUntil && Date.parse(pro.trialUntil)>now && <p>Пробный доступ {pro.tier === 'paid' ? 'возобновится после оплаченного срока и продлится ' : ''}до {date(pro.trialUntil)}</p>}
        {!expired&&!refreshing&&pro.salesOpen !== false && !pro.trialUntil && pro.tier === 'free' && <><p>Первые 30 дней по желанию, без карты и автосписаний.</p><Button disabled={locked} onClick={() => void change.run('trial')}>Попробовать Pro</Button></>}
        <p className="wr-placement-copy sm">Тестовый стенд. Деньги не списываются. Остаток пробного периода сохраняется.</p>
        <Button variant="line" to="/account/subscription?product=pro">Доступ и история заказов</Button>
        {api.previewOrder && <PreviewCheckout product="pro" eligibleForNewOrder={!locked&&!expired&&pro.tier!=='paid'} price={pro.price} onConfirmed={reload} salesOpen={pro.salesOpen} />}
        {pro.receipt && <output>Тестовый чек № {pro.receipt.id} · {pro.receipt.amount} ₽ · Pro до {date(pro.receipt.endsAt)}</output>}
      </div>
    </Card>
  </>;
}
