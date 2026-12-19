import './public-reading.css';
import { useState } from 'react';
import { studyExamples } from '../../../shared/config/public-data';
import { Card, Button, IconButton, TextField } from '../../ui';

export function GuestAssistant() {
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const send = (question: string) => {
    if (!question.trim()) return;
    const terms = question.toLocaleLowerCase('ru').match(/[\p{L}\p{N}]{4,}/gu) ?? [];
    const lesson = studyExamples.find(topic => terms.some(term => topic.title.toLocaleLowerCase('ru').includes(term.slice(0, Math.max(4, term.length - 2)))));
    setMessages(current => [...current, { role: 'user', text: question.trim() }, {
      role: 'assistant',
      text: lesson?.body ?? 'Сейчас здесь демонстрационный режим с примерами объяснений. Для свободного диалога по вашему заданию войдите в аккаунт ученика.',
    }]);
    setText('');
  };
  return <Card className="guest-assistant">
    <h2 className="trk-cardtitle">Разберёмся вместе</h2>
    <p>Попробуйте объяснение по шагам — например, как найти процент от числа.</p>
    <small>Демо без входа: готовые примеры ответов. История остаётся только на этой странице.</small>
    <div className="guest-conversation" role="log" aria-label="Диалог с помощником" aria-live="polite">
      {messages.map((message, index) => <div key={index} className={'guest-message ' + message.role}>
        <small>{message.role === 'user' ? 'Вы' : 'Помощник · демо'}</small><p>{message.text}</p>
      </div>)}
    </div>
    {!messages.length && <Button variant="line" onClick={() => send('Как найти проценты от числа?')}>Как найти процент от числа?</Button>}
    <form className="guest-compose" onSubmit={event => { event.preventDefault(); send(text); }}>
      <TextField label="Сообщение помощнику" value={text} onChange={event => setText(event.target.value)} placeholder="Напишите вопрос" maxLength={1000} />
      <IconButton icon="arrow-up" label="Отправить сообщение" type="submit" disabled={!text.trim()} />
    </form>
    <Button to="/login?next=%2Fme%2Fchats%2Fassistant" variant="line">Войти для диалога с ИИ</Button>
  </Card>;
}
