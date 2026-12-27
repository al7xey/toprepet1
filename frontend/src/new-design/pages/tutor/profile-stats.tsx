import {ListingInsightsPanel} from './listing-insights';
import {api} from '../../api';
import type {ProfileStats} from '../../api/types';
import {useQuery} from '../../api/hooks';
import {AppLayout} from '../../layout/layouts';
import {Button,Card,EmptyState,ErrorState,PageHeader} from '../../ui';

export function DialogSummary({stats}:{stats:ProfileStats}){
  const counts=stats.conversations30d,age=stats.profileHistory;
  const complete=age?.fullMonth===true;
  const headline=complete ? 'Новые диалоги за 30 дней: '+counts.newDialogs
    : counts.newDialogs>0 ? 'Новые диалоги в доступной истории: '+counts.newDialogs : 'Недостаточно данных за 30 дней';
  return <Card><section aria-label="Диалоги за 30 дней">
    <h2 className="trk-cardtitle">{headline}</h2>
    {age?.fullMonth===false&&<p>Анкета создана {new Date(age.createdAt).toLocaleDateString('ru-RU')}. Полных 30 дней истории ещё нет.</p>}
    {!age&&<p>Полнота периода наблюдения неизвестна.</p>}
    {counts.observedForDay?<p>Ответили за сутки: {counts.answeredInDay} из {counts.observedForDay}</p>:<p>Пока нет диалогов, по которым прошли полные сутки.</p>}
  </section></Card>;
}
export default function ProfileStatsPage(){
  const q=useQuery(api.profileStats?'owner-profile-stats':null,()=>api.profileStats!());
  return <AppLayout role="tutor"><PageHeader title="Результаты размещения" back={{to:'/tutor/profile',label:'В анкету'}}/>
    {!api.profileStats?<EmptyState icon="chart" title="Статистика пока недоступна" text="Здесь появятся данные о диалогах и посещениях анкеты." actions={<><Button to="/tutor/profile">К анкете</Button>{api.mode==='mock'&&<Button variant="line" to="/pricing/#pricing-tutor">Тарифы репетитора</Button>}</>} />:q.error?<ErrorState text={q.error} onRetry={q.reload} />:
      q.data?<DialogSummary stats={q.data}/>:<output>Загружаем статистику…</output>}
    <ListingInsightsPanel/>
  </AppLayout>;
}
