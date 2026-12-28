import { useCredentialFormReady } from '../../../shared/lib/use-credential-form';
import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { homeFor, useSession } from '../../api/session';
import { AuthLayout } from '../../layout/layouts';
import { resumeBookingState } from '../../lib/catalog-return';
import { safeNext } from '../../lib/safeNext';
import { Button, Icon, PageHeader, PasswordField, TextField } from '../../ui';
import { authIntent, authPath, needsEmailVerification, recoveryLinks } from './navigation';
import { AuthCard, AuthSubmissionError, emailValid, focusFirstAuthError } from './shared';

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
  const submittedFrom = useRef<Element | null>(null);
  const notice = useRef<HTMLOutputElement>(null);
  const completedReset = location.state?.passwordResetCompleted === true;
  useEffect(() => {
    if (completedReset && !user && ready) notice.current?.focus();
  }, [completedReset, ready, user]);


  if (user) {
    const destination = safeNext(next, homeFor(user.role));
    const verify = needsEmailVerification(user);
    return <Navigate to={verify ? authPath('/verify-email', next) : destination}
      state={user.role === 'student' ? (verify ? recovery.state : resumeBookingState(location.state, destination)) : undefined} replace />;
  }

  const finish = (u: Awaited<ReturnType<typeof api.login>> | undefined) => {
    if (!u) return;
    setUser(u);
  };

  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready || login.pending) return;
    const found = { email: emailValid(email) ? undefined : 'Введите корректную почту', password: !password ? 'Введите пароль' : passwordTooLong(password) ? passwordLengthMessage : undefined };
    if (found.email || found.password) {
      flushSync(() => setErrors(found));
      focusFirstAuthError(e.currentTarget, found);
      return;
    }
    setErrors({});
    submittedFrom.current = document.activeElement;
    finish(await login.run(email.trim(), password));
  };
  // Use the build-time HTTP origin, not api.mode alone: the production
  // bundle must not ship the mock-only shortcuts or their account literals.
  const showDemo = !import.meta.env.VITE_API_URL && api.mode === 'mock';
  const enterDemo = async (account: string) => {
    if (!showDemo || !ready || login.pending) return;
    setErrors({});
    submittedFrom.current = document.activeElement;
    finish(await login.run(account, 'demo'));
  };

  return (
    <AuthLayout hideSignIn>
      <PageHeader title="Вход" lead={authIntent(next)} />
      <AuthCard>
        {completedReset && (
          <output className="note plain trk-note p-auth-login-notice" ref={notice} tabIndex={-1}>
            <Icon name="check" />
            <span className="trk-note-text">Пароль изменён. Войдите с новым паролем</span>
          </output>
        )}
        <form className="trk-form p-auth-login-form" method="post" onSubmit={submit} noValidate>
          <TextField readOnly={!ready || login.pending} label="Почта" type="email" name="email" autoComplete="username" inputMode="email" placeholder="name@mail.ru" value={email} onChange={(e) => { setEmail(e.target.value); login.reset(); setErrors((c) => ({ ...c, email: undefined })); }} error={errors.email} />
          <PasswordField readOnly={!ready || login.pending} label="Пароль" name="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); login.reset(); setErrors((c) => ({ ...c, password: undefined })); }} error={errors.password} labelAction={<Link className="p-auth-inline-link" to={recovery.reset} state={recovery.state}>Забыли пароль?</Link>} />
          <AuthSubmissionError error={login.error} submittedFrom={submittedFrom} />
          <Button className="trk-contact-action" type="submit" size="lg" block disabled={!ready} loading={login.pending}>Войти</Button>
        </form>
        <p className="muted trk-auth-foot">Нет аккаунта? <Link className="p-auth-inline-link" to={authPath('/signup', next)} state={{ ...recovery.state, signupRole: location.state?.signupRole === 'tutor' ? 'tutor' : undefined }}>Зарегистрироваться</Link></p>
        {showDemo && <fieldset className="p-auth-demo">
          <legend>Быстрый демо-вход</legend>
          <Button size="s" variant="line" disabled={!ready || login.pending} onClick={() => { void enterDemo('olga@mail.ru'); }}>Войти как ученик</Button>
          <Button size="s" variant="line" disabled={!ready || login.pending} onClick={() => { void enterDemo('ekaterina@toprepet.ru'); }}>Войти как репетитор</Button>
          <Button size="s" variant="line" disabled={!ready || login.pending} onClick={() => { void enterDemo('admin@toprepet.ru'); }}>Войти как админ</Button>
        </fieldset>}
      </AuthCard>
    </AuthLayout>
  );
}
