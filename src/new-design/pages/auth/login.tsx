import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useState, type SyntheticEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { homeFor, useSession } from '../../api/session';
import { AuthLayout } from '../../layout/layouts';
import { safeNext } from '../../lib/safeNext';
import { Button, FormError, PageHeader, PasswordField, TextField } from '../../ui';
import { authPath, needsEmailVerification } from './navigation';
import { AuthCard, DemoHint, emailValid } from './shared';

/** Вход: почта и пароль. После входа возвращает туда, откуда пришли (?next=). */
export default function LoginPage() {
  const [params] = useSearchParams();
  const { user, setUser } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const next = params.get('next');
  const login = useMutation((e: string, p: string) => api.login(e, p));

  if (user) {
    const destination = safeNext(next, homeFor(user.role));
    return <Navigate to={needsEmailVerification(user) ? authPath('/verify-email', next) : destination} replace />;
  }

  const finish = (u: Awaited<ReturnType<typeof api.login>> | undefined) => {
    if (!u) return;
    setUser(u);
  };

  const submit = async (e: SyntheticEvent) => {
    e.preventDefault();
    const found = { email: emailValid(email) ? undefined : 'Введите почту, например name@mail.ru', password: !password ? 'Введите пароль' : passwordTooLong(password) ? passwordLengthMessage : undefined };
    setErrors(found);
    if (found.email || found.password) return;
    finish(await login.run(email.trim(), password));
  };

  return (
    <AuthLayout>
      <PageHeader title="Вход" center />
      <AuthCard>
        <DemoHint pending={login.pending ? email : null} onPick={async (e, p) => { setEmail(e); setPassword(p); setErrors({}); finish(await login.run(e, p)); }} />
        <form className="trk-form" onSubmit={submit} noValidate>
          <TextField label="Почта" type="email" name="email" autoComplete="username" inputMode="email" placeholder="name@mail.ru" value={email} onChange={(e) => { setEmail(e.target.value); setErrors((c) => ({ ...c, email: undefined })); }} error={errors.email} />
          <PasswordField label="Пароль" name="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setErrors((c) => ({ ...c, password: undefined })); }} error={errors.password} labelAction={<Link className="acc sm" to="/reset-password">Забыли пароль?</Link>} />
          <FormError error={login.error} />
          <Button className="trk-contact-action" type="submit" size="lg" block loading={login.pending}>Войти</Button>
        </form>
        <p className="muted trk-auth-foot">Нет аккаунта? <Link className="acc" to={authPath('/signup', next)}>Зарегистрироваться</Link></p>
      </AuthCard>
    </AuthLayout>
  );
}
