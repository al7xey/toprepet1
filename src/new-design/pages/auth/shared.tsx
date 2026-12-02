import { useState, type ReactNode } from 'react';
import { api } from '../../api';
import { Button, Card } from '../../ui';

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
          <div key={a.email} className="trk-demo-option">
            <Button icon={a.icon} block loading={pending === a.email} disabled={Boolean(pending)} onClick={() => onPick(a.email, 'demo')}>
              {a.label}
            </Button>
            <span className="muted">{a.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export const emailValid = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());
