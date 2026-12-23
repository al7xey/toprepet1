import {ListingInsightsPanel} from './listing-insights';
import {api} from '../../api';
import type {ProfileStats} from '../../api/types';
import {useQuery} from '../../api/hooks';
import {AppLayout} from '../../layout/layouts';
import {Button,Card,PageHeader} from '../../ui';

export function DialogSummary({stats}:{stats:ProfileStats}){
  const counts=stats.conversations30d,age=stats.profileHistory;
  return <Card><section aria-label="Диалоги за 30 дней">
    <h2 className="trk-cardtitle">{age?.fullMonth===false&&!counts.newDialogs?'Новая анкета: диалогов пока нет':'Новые диалоги за 30 дней: '+counts.newDialogs}</h2>
    {age?.fullMonth===false&&<p>Анкета создана {new Date(age.createdAt).toLocaleDateString('ru-RU')}. Полных 30 дней истории ещё нет.</p>}
    {counts.observedForDay?<p>Ответили за сутки: {counts.answeredInDay} из {counts.observedForDay}</p>:<p>Пока нет диалогов, по которым прошли полные сутки.</p>}
  </section></Card>;
}
export default function ProfileStatsPage(){
  const q=useQuery(api.profileStats?'owner-profile-stats':null,()=>api.profileStats!());
  return <AppLayout role="tutor"><PageHeader title="Результаты размещения" back={{to:'/tutor/profile',label:'В анкету'}}/>
    {!api.profileStats?<p>Статистика недоступна в этой версии.</p>:q.error?<Button variant="line" onClick={q.reload}>Загрузить статистику ещё раз</Button>:
      q.data?<DialogSummary stats={q.data}/>:<output>Загружаем статистику…</output>}
    <ListingInsightsPanel/>
  </AppLayout>;
}
