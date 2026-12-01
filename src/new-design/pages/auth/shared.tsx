import { useState, type ReactNode } from 'react';
import { api } from '../../api';
import { Card, Icon } from '../../ui';

/** Рамка форм входа и регистрации: карточка по центру. */
export function AuthCard({ children }: { children: ReactNode }) {
  return <Card className="trk-auth-card" pad="lg">{children}</Card>;
}

export const DEMO_ACCOUNTS = [
  { label: 'Ученик', email: 'olga@mail.ru', icon: 'book', text: 'Уроки, заявки, чаты' },
  { label: 'Репетитор', email: 'anastasia@toprepet.ru', icon: 'school', text: 'Расписание и отклики' },
  { label: 'Админ', email: 'admin@toprepet.ru', icon: 'shield', text: 'Модерация анкет' },
];

/** Подсказка с демо-аккаунтами: только пока работает мок, с настоящим бэкендом её нет. */
export function DemoHint({ onPick, pending }: { onPick: (email: string, password: string) => void; pending?: string | null }) {
  const [open] = useState(api.mode === 'mock');
  if (!open) return null;
  return (
    <section className="trk-demo-box" aria-labelledby="demo-title">
      <div className="trk-demo-head"><b id="demo-title">Быстрый демо-вход</b><span className="muted sm">Данные хранятся в вашем браузере, пароль — demo</span></div>
      <div className="trk-demo-roles">
        {DEMO_ACCOUNTS.map((a) => (
          <button key={a.email} type="button" className="trk-demo-role" aria-busy={pending === a.email || undefined} onClick={() => onPick(a.email, 'demo')}>
            <span className="trk-demo-ic"><Icon name={pending === a.email ? 'clock' : a.icon} /></span>
            <b>{a.label}</b><span>{a.text}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export const emailValid = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());
