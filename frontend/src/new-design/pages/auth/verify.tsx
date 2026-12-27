import { useCredentialFormReady } from '../../../shared/lib/use-credential-form';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { homeFor, useSession } from '../../api/session';
import type { User } from '../../api/types';
import { AuthLayout } from '../../layout/layouts';
import { Button, ErrorState, Icon, LoadingList, PageHeader, TextField, useToast } from '../../ui';
import { AuthCard, AuthSubmissionError } from './shared';
import { resumeBookingState } from '../../lib/catalog-return';
import { afterEmailCheck, recoveryLinks, afterSignup, authPath, needsEmailVerification } from './navigation';

const RESEND_SECONDS = 60;

/** Reachable only for a signed-in HTTP user whose response explicitly says the email is not verified. */
export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const next = params.get('next');
  const { state } = useLocation();
  const { user, checking, error, retry } = useSession();
  if (checking || error) return <AuthLayout>
    <PageHeader title="Подтверждение почты" />
    <AuthCard>{checking ? <LoadingList rows={2} /> : <ErrorState text={error!} onRetry={retry} />}</AuthCard>
  </AuthLayout>;
  if (!user) return <Navigate to={authPath('/login', next)} state={recoveryLinks(next, state).state} replace />;
  if (!needsEmailVerification(user)) {
    const { to } = afterEmailCheck(user, next);
    return <Navigate to={to} state={user.role === 'student' ? resumeBookingState(state, to) : undefined} replace />;
  }

  const justSent = state?.userId === user.id && typeof state.sentAt === 'number' ? state.sentAt : 0;
  return <VerificationForm key={user.id} user={user} sentAt={justSent} />;
}

function VerificationForm({ user, sentAt }: { user: User; sentAt: number }) {
  const { setUser } = useSession();
  const toast = useToast();
  const [lastSentAt, setLastSentAt] = useState(sentAt);
  const [now, setNow] = useState(Date.now);
  const left = Math.min(RESEND_SECONDS, Math.max(0, Math.ceil((lastSentAt + RESEND_SECONDS * 1000 - now) / 1000)));
  const [code, setCode] = useState('');
  const ready = useCredentialFormReady();
  const resend = useMutation(async () => { await api.resendVerification(); return true; });
  const confirm = useMutation((token: string) => api.verifyEmail(token));
  const pending = resend.pending || confirm.pending;
  const submittedFrom = useRef<Element | null>(null);

  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [left, now]);

  const sendAgain = async () => {
    if (!ready || left > 0 || pending) return;
    confirm.reset();
    submittedFrom.current = document.activeElement;
    if (!(await resend.run())) return;
    const currentTime = Date.now();
    setLastSentAt(currentTime);
    setNow(currentTime);
    // Do not discard a code the user typed or autofilled while the resend was pending.
    toast('Письмо отправлено ещё раз');
  };
  const submitCode = async () => {
    if (!ready || !/^\d{6}$/.test(code) || pending) return;
    resend.reset();
    submittedFrom.current = document.activeElement;
    const verified = await confirm.run(code);
    if (verified) setUser(verified);
  };

  return (
    <AuthLayout>
      <PageHeader title="Проверьте почту" lead="Введите шестизначный код из письма. Он действует 10 минут." />
      <AuthCard>
        <p className="p-auth-destination">Почта аккаунта: <strong>{user.email}</strong></p>
        <form className="trk-form" method="post" onSubmit={(event) => { event.preventDefault(); void submitCode(); }}>
          <TextField readOnly={!ready} label="Код из письма" name="verificationCode" value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); confirm.reset(); }} inputMode="numeric" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={12} placeholder="000000" />
          <Button className="trk-contact-action" size="lg" type="submit" block disabled={!ready || code.length !== 6 || resend.pending} loading={confirm.pending}>Подтвердить почту</Button>
          <AuthSubmissionError error={resend.error ?? confirm.error} submittedFrom={submittedFrom} />
          <div className="p-auth-resend-panel">
            <p className="p-auth-resend">Нет письма? Проверьте папку «Спам» или запросите новый код.</p>
            <Button variant="line" size="lg" block onClick={sendAgain} disabled={!ready || left > 0 || confirm.pending} loading={resend.pending}>Отправить код ещё раз</Button>
            {left > 0 && <span className="p-auth-cooldown sm muted">Повтор через {left} с</span>}
          </div>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}

/** Ссылка из письма: /auth/verify?token=… */
export function VerifyByTokenPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, checking, error: sessionError, setUser } = useSession();
  const result = useQuery(token ? `verify-${token}` : null, () => api.verifyEmail(token));
  const verified = result.data;
  const heading = useRef<HTMLHeadingElement>(null);
  const failed = !token || Boolean(result.error);
  const unverified = Boolean(user && !checking && !sessionError && needsEmailVerification(user));
  const canRetry = Boolean(token && result.error && (!result.status || result.status >= 500));
  useEffect(() => { if (verified) setUser(verified); }, [verified, setUser]);
  useEffect(() => {
    if (failed && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [failed]);

  if (verified) return <Navigate to={afterSignup(verified)} replace />;
  // Only describe the current authenticated account, never the identity behind an unusable link.
  if (failed && !canRetry && checking) return <AuthLayout><PageHeader title="Подтверждение почты" /><AuthCard><LoadingList rows={2} /></AuthCard></AuthLayout>;
  if ((!token || result.status === 400) && !checking && !sessionError && user?.emailVerified === true) return <AuthLayout>
    <PageHeader title="Ваша почта уже подтверждена" titleRef={heading} />
    <AuthCard><Button to={homeFor(user.role)} size="lg" block>Перейти в кабинет</Button></AuthCard>
  </AuthLayout>;
  return (
    <AuthLayout hideSignIn={failed && !user}>
      <PageHeader title={failed ? 'Не удалось подтвердить почту' : 'Подтверждаем почту'} titleRef={heading} />
      <AuthCard>
        {failed ? <div className="p-auth-link-state">
          <p role="alert">{result.error ?? 'Ссылка устарела или неполная.'}
            {!canRetry && !unverified && ' Войдите в свой аккаунт, чтобы запросить новый код.'}</p>
          {canRetry && <Button block onClick={result.reload}>Повторить проверку</Button>}
          {unverified
            ? <Link className="p-auth-inline-link" to="/verify-email">Запросить новый код</Link>
            : <Link className="p-auth-inline-link" to="/login">Войти и запросить код</Link>}
        </div> : <output className="p-auth-link-state">
          <span className="p-auth-reset-icon" aria-hidden="true"><Icon name="clock" size={24} /></span>
          <span>Проверяем ссылку из письма.</span>
        </output>}
      </AuthCard>
    </AuthLayout>
  );
}
