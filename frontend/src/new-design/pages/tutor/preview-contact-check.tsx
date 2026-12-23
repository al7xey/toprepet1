import { useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { ContactKind } from '../../api/types';
import { Button, CardTitle, FormError, TextField } from '../../ui';

export function PreviewContactCheck() {
  const status = useQuery('tutor-preview-contacts', () => api.getPreviewContacts!());
  return <section className="trk-form" aria-label="Проверка контактов">
    <CardTitle>Проверка контактов</CardTitle>
    <p className="muted sm">Локальный стенд: только тестовые адреса и номера. Код выдаёт оператор стенда, письма и СМС не отправляются.</p>
    {status.error && <><FormError error={status.error} /><Button size="s" onClick={status.reload}>Повторить</Button></>}
    {status.data && (['email','phone'] as const).map(channel =>
      <Channel key={channel} channel={channel} done={status.data![channel]} pending={status.data?.pending?.[channel]} onDone={status.reload}/>)}
  </section>;
}

function Channel({channel, done, pending, onDone}:{channel:ContactKind;done:boolean;pending?:string;onDone:()=>void}) {
  const [phone,setPhone] = useState('');
  const [code,setCode] = useState('');
  const [id,setId] = useState('');
  const challenge = id || pending;
  const label = channel === 'email' ? 'почту' : 'телефон';
  const issue = useMutation(() => api.issuePreviewContact!(channel, channel === 'phone' ? phone : undefined));
  const verify = useMutation(() => api.verifyPreviewContact!(channel,challenge!,code));
  return <div className="trk-form" aria-label={channel === 'email' ? 'Почта' : 'Телефон'}>
    {done ? <p>{channel === 'email' ? 'Почта подтверждена' : 'Телефон подтверждён'} на стенде</p> : <>
      {channel === 'phone' && <TextField label="Тестовый телефон" type="tel" placeholder="+12025550100" value={phone} onChange={e=>setPhone(e.target.value)}/>}
      <Button size="s" variant="line" loading={issue.pending} onClick={async()=>{
        const result=await issue.run(); if(result){setId(result.challenge);setCode('');verify.reset();}
      }}>{challenge ? 'Запросить другой код' : 'Проверить '+label}</Button>
      {challenge && <>
        <p className="muted sm">Номер запроса для оператора: <code data-testid={'challenge-'+channel}>{challenge}</code></p>
        <TextField label={'Код: '+(channel==='email'?'почта':'телефон')} inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/>
        <Button size="s" loading={verify.pending} disabled={!/^[0-9]{6}$/.test(code)} onClick={async()=>{if(await verify.run())onDone();}}>Подтвердить {label}</Button>
      </>}
      <FormError error={issue.error || verify.error}/>
    </>}
  </div>;
}
