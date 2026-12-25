import {useState} from 'react';
import {Button,TextField} from '../../ui';
import {DisclosureSummary} from '../../ui/disclosure';
import {civilDateLabel} from '../../lib/format';

import type {PracticeSchedule as Schedule} from '../../api/types';

export function PracticePreferences({schedule,active,pending,topic,save,full}:{schedule:Schedule;active:boolean;pending:boolean;topic:string;save:(action:string,body?:Record<string,unknown>)=>void;full:boolean}){
  const [goal,setGoal]=useState(schedule.goal),[target,setTarget]=useState(schedule.target??''),[time,setTime]=useState(String(schedule.minutes??''));
  const minutes=Number(time);
  const changed=goal.trim()!==schedule.goal||target!==schedule.target||minutes!==schedule.minutes;
  return <div className="trk-form">
    {schedule.goal&&<p><strong>{schedule.goal}</strong> · до {schedule.target ? <time dateTime={schedule.target}>{civilDateLabel(schedule.target) ?? 'Дата уточняется'}</time> : 'дата уточняется'} · {schedule.minutes} мин в день</p>}
    {active&&<details open={full||undefined}><DisclosureSummary>{schedule.goal?'Изменить план':'Выбрать цель и время'}</DisclosureSummary>
      <form className="trk-form" onSubmit={e=>{e.preventDefault();if(changed)save('goal',{goal,target,minutes});}}>
        <TextField label="Моя цель" value={goal} maxLength={160} required onChange={e=>setGoal(e.target.value)}/>
        <TextField label="Дата цели" type="date" value={target} min={schedule.today} required onChange={e=>setTarget(e.target.value)}/>
        <TextField label="Минут в день" type="number" inputMode="numeric" value={time} min={5} max={240} required onChange={e=>setTime(e.target.value)}/>
        <Button type="submit" variant="line" disabled={pending||!changed||!goal.trim()||!target||target<schedule.today||!Number.isInteger(minutes)||minutes<5||minutes>240}>Сохранить план</Button>
      </form></details>}
    {active&&topic&&<>
      {schedule.resumeOn?<><p>Следующее занятие · <time dateTime={schedule.resumeOn}>{civilDateLabel(schedule.resumeOn) ?? 'Дата уточняется'}</time></p><Button variant="line" disabled={pending} onClick={()=>save('resume')}>Вернуть занятие на сегодня</Button></>:
        <Button variant="line" disabled={pending} onClick={()=>save('postpone')}>Перенести на завтра</Button>}
      {schedule.baseline?<p>Последняя диагностика по выбранной теме: {schedule.baseline.score} из {schedule.baseline.total}.</p>:
        <Button variant="line" to={'/learn/'+topic+'?practice=library'}>Пройти диагностику по теме</Button>}
    </>}
    {schedule.progress.length>0&&<details open={full||undefined}><DisclosureSummary>Прогресс по темам</DisclosureSummary><ul>
      {schedule.progress.map(t=><li key={t.topic}><b>{t.subject} · {t.title}</b>
        <p>Новые задания: {t.fresh}. Верно с первого раза: {t.newCorrect}. Ошибки: {t.errors}. Пропуски: {t.skips}.</p>
        {t.repeats>0&&<p>Другие примеры на повторении: {t.repeats}. Верно: {t.repeatCorrect}.</p>}</li>)}
    </ul></details>}
  </div>;
}
