import '../../ui/plan-material.css';
import {Activity,useLayoutEffect,useRef,useState} from 'react';
import {api} from '../../api';
import {useQuery} from '../../api/hooks';
import {usePolling} from '../../lib/usePolling';
import type {ListingInsights} from '../../api/types';
import {Card,Button} from '../../ui';
import './listing-insights.css';

const number=new Intl.NumberFormat('ru-RU');
const percent=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});
const display=(n:number|null)=>n===null?'Нет данных':number.format(n);
const pct=(n:number|null)=>n===null?'Недостаточно данных':percent.format(n);
const day=(iso:string)=>date.format(new Date(iso));
const period=(from:string,to:string)=>day(from)+' – '+date.format(new Date(new Date(to).getTime()-1));
const sourceNames:Record<string,string>={community:'Сообщества',search:'Поиск',ad:'Реклама',recommend:'Рекомендации',unknown:'Другие',unmarked:'Без метки'};
const metrics=[['impressions','Показы в каталоге'],['views','Открытия анкеты'],['contacts','Новые диалоги после просмотра']] as const;

export function InsightsBody({stats}:{stats:ListingInsights}){
  const c=stats.current,p=stats.previous;
  return <section className="pro-insights" aria-label="Подробная статистика">
    <Card>
      <h2 className="trk-cardtitle">Как находят вашу анкету</h2>
      <p>{period(c.from,c.to)} · Только визиты с согласием на аналитику. Один визит длится до 30 минут.</p>
      {c.coverage==='none'?<p>За этот период наблюдений пока нет. Это не значит, что анкету никто не открывал.</p>:<>
        {c.coverage==='partial'&&<p>Наблюдения охватывают только часть периода.</p>}
        <dl className="pro-stat-grid">{metrics.map(([key,title])=><div key={key}><dt>{title}</dt><dd>{display(c[key])}</dd></div>)}</dl>
        <dl className="pro-stat-lines"><div><dt>После показа открыли анкету</dt><dd>{pct(c.impressionToView)}</dd></div>
          <div><dt>После просмотра начали диалог</dt><dd>{pct(c.viewToContact)}</dd></div></dl>
        <p>Переход засчитывается, только если оба действия были в одном визите.</p>
      </>}
    </Card>
    <Card><h2 className="trk-cardtitle">Сравнение за 14 дней</h2>
      <p>Предыдущий период: {period(p.from,p.to)}. Даты по UTC, без сегодняшнего дня.</p>
      {c.coverage!=='observed'||p.coverage!=='observed'?<p>Для сравнения нужны два полных периода наблюдений.</p>:
        <dl className="pro-stat-lines">{metrics.map(([key,title])=><div key={key}><dt>{title}</dt><dd>{display(p[key])} → {display(c[key])}</dd></div>)}</dl>}
      <details><summary>Посмотреть по дням</summary>
        <table><caption className="trk-sr">Наблюдения по дням, UTC; прочерк означает отсутствие данных</caption><thead><tr><th>Дата</th><th>Показы</th><th>Открытия</th><th>Диалоги</th></tr></thead>
          <tbody>{[...stats.daily].reverse().map(d=><tr key={d.date}><th scope="row">{day(d.date)}</th><td>{d.impressions??'—'}</td><td>{d.views??'—'}</td><td>{d.contacts??'—'}</td></tr>)}</tbody></table>
        <small>Прочерк означает отсутствие данных.</small>
      </details>
    </Card>
    <Card><h2 className="trk-cardtitle">Откуда приходят</h2>
      {stats.sources.length?<><p>Источники минимум с 5 визитами. Малые группы не раскрываются.</p>
        <dl className="pro-stat-lines">{stats.sources.map(s=><div key={s.source}><dt>{sourceNames[s.source]??'Другие'}</dt><dd>{s.visits} визитов{s.contacts!==null?' · диалоги: '+s.contacts:''}</dd></div>)}</dl></>:
        <p>Пока нет источников с достаточным числом визитов.</p>}
    </Card>
    {c.coverage==='observed'&&((c.impressions??0)>=10&&c.viewsAfterImpression===0||(c.views??0)>=10&&c.contactsAfterView===0)&&<Card>
      <h2 className="trk-cardtitle">Что можно проверить</h2><p>{(c.impressions??0)>=10&&c.viewsAfterImpression===0?'Были показы, но не зафиксировано переходов из каталога. Посмотрите, видны ли в карточке предмет и стоимость.':'Были просмотры, но не зафиксировано новых диалогов в тех же визитах. Проверьте расписание и понятность условий.'} Это подсказка, а не установленная причина.</p>
      {(c.impressions??0)>=10&&c.viewsAfterImpression===0 ? <Button variant="line" size="s" to="/tutor/profile">Проверить анкету</Button> : <Button variant="line" size="s" to="/tutor/schedule">Проверить расписание</Button>}
    </Card>}
  </section>;
}
export function ListingInsightsPanel(){
  const q=useQuery(api.listingInsights?'my-pro-listing-insights':null,()=>api.listingInsights!());
  // Poll the entitlement only while this panel is visible. A normal free
  // response (403) may change when the user activates Pro in another tab.
  const reading=useRef({loading:q.loading,status:q.status,error:q.error}), lastRefresh=useRef(-Infinity);
  useLayoutEffect(()=>{reading.current={loading:q.loading,status:q.status,error:q.error};},[q.loading,q.status,q.error]);
  const refresh=()=>{
    if(!api.listingInsights||document.visibilityState!=='visible'||reading.current.loading)return;
    reading.current.loading=true;lastRefresh.current=Date.now();q.reload();
  };
  usePolling(()=>{
    const state=reading.current;
    if(state.status!==404&&(!state.error||state.status===403)&&Date.now()-lastRefresh.current>=1000)refresh();
  },60_000);

  // useQuery retains successful data during subsequent reads. Preserve a
  // confirmed access denial or read failure until a successful fresh result,
  // rather than flashing outdated detailed statistics while checking access.
  const [failed,setFailed]=useState<{status?:number;code?:string;error:string}|null>(null);
  if(q.error&&(failed?.status!==q.status||failed?.code!==q.errorCode||failed?.error!==q.error))setFailed({status:q.status,code:q.errorCode,error:q.error});
  if(!q.loading&&!q.error&&failed!==null)setFailed(null);
  const status=q.status??(q.loading?failed?.status:undefined);
  const code=q.errorCode??(q.loading?failed?.code:undefined);
  const error=q.error??(q.loading?failed?.error:undefined);
  if(!api.listingInsights||status===404) return null;
  if(status===403 && code==='pro_required') return <Card className="plan-surface plan-surface--pro"><h2 className="trk-cardtitle">Подробная статистика в Pro</h2><p>Показы, переходы в анкету и новые диалоги по дням.</p>
    <Button to="/account/subscription?product=pro&from=insights" variant="line">Оформить Pro</Button></Card>;
  if(status===401 || status===403) return <Card><p role="alert">Нет доступа к подробной статистике этой анкеты.</p><Button variant="line" onClick={refresh} loading={q.loading}>Повторить</Button></Card>;
  if(error) return <Card><p role="alert">Не удалось загрузить подробную статистику.</p><Button variant="line" loading={q.loading} onClick={refresh}>Повторить</Button></Card>;
  return q.data?<><Activity mode={q.loading?'hidden':'visible'}><InsightsBody stats={q.data}/></Activity>{q.loading&&<output>Проверяем доступ к подробной статистике…</output>}</>:<output>Загружаем подробную статистику…</output>;
}
