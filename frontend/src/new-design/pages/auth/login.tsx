import { useCredentialFormReady } from '../../../shared/lib/use-credential-form';
import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useState, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { homeFor, useSession } from '../../api/session';
import { AuthLayout } from '../../layout/layouts';
import { resumeBookingState } from '../../lib/catalog-return';
import { safeNext } from '../../lib/safeNext';
import { Button, FormError, PageHeader, PasswordField, TextField } from '../../ui';
import { authPath, needsEmailVerification, recoveryLinks } from './navigation';
import { AuthCard, DemoHint, emailValid, focusFirstAuthError } from './shared';

/** Вход: почта и пароль. После входа возвращает туда, откуда пришли (?next=). */
export default function LoginPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const { user, setUser } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const ready = useCredentialFormReady();
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const next = params.get('next');
  const recovery = recoveryLinks(next, location.state);
  const login = useMutation((e: string, p: string) => api.login(e, p));

  if (user) {
    const destination = safeNext(next, homeFor(user.role));
    const verify = needsEmailVerification(user);
    return <Navigate to={verify ? authPath('/verify-email', next) : destination}
      state={!verify && user.role === 'student' ? resumeBookingState(location.state, destination) : undefined} replace />;
  }

  const finish = (u: Awaited<ReturnType<typeof api.login>> | undefined) => {
    if (!u) return;
    setUser(u);
  };

  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready) return;
    const found = { email: emailValid(email) ? undefined : 'Введите почту, например name@mail.ru', password: !password ? 'Введите пароль' : passwordTooLong(password) ? passwordLengthMessage : undefined };
    if (found.email || found.password) {
      flushSync(() => setErrors(found));
      focusFirstAuthError(e.currentTarget, found);
      return;
    }
    setErrors({});
    finish(await login.run(email.trim(), password));
  };

  return (
    <AuthLayout>
      <PageHeader title="Вход" center />
      <AuthCard>
        <DemoHint disabled={!ready} pending={login.pending ? email : null} onPick={async (e, p) => { setEmail(e); setPassword(p); setErrors({}); finish(await login.run(e, p)); }} />
        <form className="trk-form" method="post" onSubmit={submit} noValidate>
          <TextField readOnly={!ready} label="Почта" type="email" name="email" autoComplete="username" inputMode="email" placeholder="name@mail.ru" value={email} onChange={(e) => { setEmail(e.target.value); setErrors((c) => ({ ...c, email: undefined })); }} error={errors.email} />
          <PasswordField readOnly={!ready} label="Пароль" name="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setErrors((c) => ({ ...c, password: undefined })); }} error={errors.password} labelAction={<Link className="acc sm" to={recovery.reset} state={recovery.state}>Забыли пароль?</Link>} />
          <FormError error={login.error} />
          <Button className="trk-contact-action" type="submit" size="lg" block disabled={!ready} loading={login.pending}>Войти</Button>
        </form>
        <p className="muted trk-auth-foot">Нет аккаунта? <Link className="acc" to={authPath('/signup', next)}>Зарегистрироваться</Link></p>
      </AuthCard>
    </AuthLayout>
  );
}
