import { SIGNUP_TERMS_VERSION } from '../../lib/signup-terms';
import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useState, type SyntheticEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import type { Role } from '../../api/types';
import { useSession } from '../../api/session';
import { AuthLayout } from '../../layout/layouts';
import { Button, Tabs, Checkbox, FormError, PageHeader, PasswordField, TextField } from '../../ui';
import { AuthCard, emailValid } from './shared';
import { afterSignup, authPath, needsEmailVerification } from './navigation';

type SignupRole = Exclude<Role, 'admin'>;

/** Регистрация ученика или репетитора. Роль можно передать ссылкой: /signup?role=tutor. */
export default function SignupPage() {
  const [params] = useSearchParams();
  const next = params.get('next');
  const { user, setUser } = useSession();
  const [role, setRole] = useState<SignupRole>(params.get('role') === 'tutor' ? 'tutor' : 'student');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [agree, setAgree] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; repeat?: string; agree?: string }>({});
  // ошибка поля уходит, как только человек начал её исправлять
  const field = (key: keyof typeof errors, set: (value: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current)); };
  const signup = useMutation((input: Parameters<typeof api.signup>[0]) => api.signup(input));

  if (user) return needsEmailVerification(user)
    ? <Navigate to={authPath('/verify-email', next)} state={sentAt ? { sentAt, userId: user.id } : undefined} replace />
    : <Navigate to={afterSignup(user, next)} replace />;

  const submit = async (e: SyntheticEvent) => {
    e.preventDefault();
    const found = {
      name: name.trim().length >= 2 ? undefined : 'Введите имя',
      email: emailValid(email) ? undefined : 'Введите почту, например name@mail.ru',
      password: !password ? 'Введите пароль' : passwordTooLong(password) ? passwordLengthMessage : undefined,
      repeat: repeat === password ? undefined : 'Пароли не совпадают',
      agree: agree ? undefined : 'Нужно согласие, чтобы создать аккаунт',
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const created = await signup.run({ role, name: name.trim(), email: email.trim(), password, termsVersion: SIGNUP_TERMS_VERSION });
    if (created) {
      // Django sends the first message on signup, but not when an existing user logs in.
      if (needsEmailVerification(created)) setSentAt(Date.now());
      setUser(created);
    }
  };

  return (
    <AuthLayout>
      <PageHeader title="Регистрация" center />
      <AuthCard>
        <form className="trk-form" onSubmit={submit} noValidate>
          <Tabs<SignupRole> wide value={role} onChange={setRole} items={[
            { value: 'student', label: 'Хочу учиться', icon: 'book' },
            { value: 'tutor', label: 'Хочу преподавать', icon: 'school' },
          ]} />
          <TextField label="Имя" name="name" autoComplete="given-name" value={name} onChange={field('name', setName)} error={errors.name} />
          <TextField label="Почта" type="email" name="email" autoComplete="email" inputMode="email" placeholder="name@mail.ru" value={email} onChange={field('email', setEmail)} error={errors.email} />
          <PasswordField label="Пароль" name="password" autoComplete="new-password" placeholder="Введите пароль" value={password} onChange={field('password', setPassword)} error={errors.password} />
          <PasswordField label="Повторите пароль" noStrength autoComplete="new-password" placeholder="Введите пароль ещё раз" value={repeat} onChange={field('repeat', setRepeat)} error={errors.repeat} />
          <div>
            <Checkbox checked={agree} onChange={(v) => { setAgree(v); setErrors((c) => (c.agree ? { ...c, agree: undefined } : c)); }}>
              Принимаю правила регистрации
            </Checkbox>
            <p className="sm muted">
              <Link className="acc" to="/legal/terms/" target="_blank" rel="noopener noreferrer">Условия использования</Link>
              {' · '}
              <Link className="acc" to="/legal/terms/#registration-data" target="_blank" rel="noopener noreferrer">Как используются данные</Link>
            </p>
            {errors.agree && <span className="trk-error">{errors.agree}</span>}
          </div>
          <FormError error={signup.error} />
          <Button className="trk-contact-action" type="submit" size="lg" block loading={signup.pending}>Создать аккаунт</Button>
        </form>
        <p className="muted trk-auth-foot">Уже есть аккаунт? <Link className="acc" to={authPath('/login', next)}>Войти</Link></p>
      </AuthCard>
    </AuthLayout>
  );
}
