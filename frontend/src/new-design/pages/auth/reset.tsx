import { useCredentialFormReady } from '../../../shared/lib/use-credential-form';
import { newPasswordError, newPasswordHint } from '../../lib/password';
import { useEffect, useId, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation } from '../../api/hooks';
import { AuthLayout } from '../../layout/layouts';
import { Button, Icon, PageHeader, PasswordField, TextField } from '../../ui';
import { recoveryLinks } from './navigation';
import { AuthCard, AuthSubmissionError, emailValid, focusFirstAuthError } from './shared';

/** Сброс пароля: письмо со ссылкой, по ссылке (?token=) — форма нового пароля. Не раскрываем, есть ли такая почта в сервисе. */
export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  const token = params.get('token');
  const links = recoveryLinks(params.get('next'), state);
  return token ? <NewPasswordPage key={token} token={token} links={links} /> : <RequestPage links={links} />;
}

type RecoveryLinks = ReturnType<typeof recoveryLinks>;

function NewPasswordPage({ token, links }: { token: string; links: RecoveryLinks }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  const activeVisit = useRef<string | null>(null);
  useLayoutEffect(() => {
    activeVisit.current = key;
    return () => { activeVisit.current = null; };
  }, [key]);
  const [password, setPassword] = useState('');
  const ready = useCredentialFormReady();
  const [error, setError] = useState<string | undefined>();
  const submittedFrom = useRef<Element | null>(null);
  const [unusable, setUnusable] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (unusable) title.current?.focus(); }, [unusable]);
  const confirm = useMutation(async (value: string) => {
    try { await api.confirmPasswordReset(token, value); return true; }
    catch (reason) {
      if (reason instanceof ApiError && reason.code === 'token') {
        setPassword('');
        setUnusable(true);
        return false;
      }
      if (reason instanceof ApiError && reason.code === 'invalid_password') {
        flushSync(() => setError(reason.message));
        const active = document.activeElement;
        if (form.current && (active === submittedFrom.current || active === document.body)) focusFirstAuthError(form.current, { 'new-password': reason.message });
        return false;
      }
      throw reason;
    }
  });
  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready || confirm.pending) return;
    const message = newPasswordError(password);
    if (message) {
      flushSync(() => setError(message));
      focusFirstAuthError(e.currentTarget, { 'new-password': message });
      return;
    }
    setError(undefined);
    submittedFrom.current = document.activeElement;
    // Confirmation may already be committed by the server even after the
    // person leaves this form. Only the submitting visit can navigate.
    const address = window.location.href;
    if (await confirm.run(password) && activeVisit.current === key && window.location.href === address) {
      void navigate(links.login, { replace: true, state: { ...links.state, passwordResetCompleted: true } });
    }
  };
  if (unusable) return <AuthLayout>
    <PageHeader title="Ссылка больше не действует" titleRef={title} />
    <AuthCard>
      <p>Запросите новое письмо, чтобы сменить пароль.</p>
      <Link className="p-auth-inline-link" to={links.reset} state={links.state}>Запросить новую ссылку</Link>
    </AuthCard>
  </AuthLayout>;
  return (
    <AuthLayout>
      <PageHeader title="Новый пароль" />
      <AuthCard>
        <form ref={form} className="trk-form" method="post" onSubmit={submit} noValidate>
          <PasswordField readOnly={!ready || confirm.pending} noStrength label="Новый пароль" hint={newPasswordHint} name="new-password" autoComplete="new-password"
            value={password} onChange={(e) => { setPassword(e.target.value); setError(undefined); confirm.reset(); }} error={error} />
          <AuthSubmissionError error={confirm.error} submittedFrom={submittedFrom} />
          <Button type="submit" size="lg" block disabled={!ready} loading={confirm.pending}>Сохранить пароль</Button>
          <p className="muted trk-auth-foot"><Link className="p-auth-inline-link" to={links.reset} state={links.state}>Запросить новую ссылку</Link></p>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}

function RequestPage({ links }: { links: RecoveryLinks }) {
  const [email, setEmail] = useState('');
  const ready = useCredentialFormReady();
  const [error, setError] = useState<string | undefined>();
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const edit = useRef(false);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const submittedFrom = useRef<Element | null>(null);
  const reset = useMutation(async (value: string) => { await api.requestPasswordReset(value); return true; });

  useEffect(() => {
    const field = !sentEmail && edit.current ? form.current?.elements.namedItem('email') : null;
    const target = sentEmail ? title.current : field instanceof HTMLInputElement ? field : null;
    edit.current = false;
    if (!target) return;
    target.focus({ preventScroll: true });
    (target.closest('.trk-field') ?? target).scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  }, [sentEmail]);

  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready || reset.pending) return;
    const address = email.trim();
    if (!emailValid(address)) {
      const message = 'Введите почту, например name@mail.ru';
      flushSync(() => setError(message));
      focusFirstAuthError(e.currentTarget, { email: message });
      return;
    }
    setError(undefined);
    submittedFrom.current = document.activeElement;
    if (await reset.run(address)) setSentEmail(address);
  };

  return (
    <AuthLayout hideSignIn>
      <PageHeader title="Сброс пароля" lead={sentEmail ? undefined : 'Укажите почту аккаунта, и мы отправим ссылку для смены пароля.'} />
      <AuthCard>
        {sentEmail ? (
          <section className="p-auth-reset-result" aria-labelledby={titleId}>
            <span className="p-auth-reset-icon" aria-hidden="true"><Icon name="send" size={25} /></span>
            <h2 id={titleId} ref={title} tabIndex={-1}>Проверьте почту</h2>
            <b className="p-auth-email">{sentEmail}</b>
            <p>Если этот адрес привязан к аккаунту, на него придёт ссылка для нового пароля. Проверьте и папку «Спам».</p>
            <div className="p-auth-reset-actions">
              <Link className="p-auth-inline-link" to={links.login} state={links.state}>Вернуться ко входу</Link>
              <Button variant="line" size="s" onClick={() => { edit.current = true; setEmail(sentEmail); setSentEmail(null); }}>Изменить почту</Button>
            </div>
          </section>
        ) : (
          <form ref={form} className="trk-form" method="post" onSubmit={submit} noValidate>
            <TextField readOnly={!ready || reset.pending} label="Почта" type="email" name="email" autoComplete="email" inputMode="email" placeholder="name@mail.ru"
              value={email} onChange={(e) => { setEmail(e.target.value); setError(undefined); if (reset.error) reset.reset(); }} error={error} />
            <AuthSubmissionError error={reset.error} submittedFrom={submittedFrom} />
            <Button type="submit" size="lg" block disabled={!ready} loading={reset.pending}>Отправить ссылку</Button>
            <p className="muted trk-auth-foot"><Link className="p-auth-inline-link" to={links.login} state={links.state}>Вернуться ко входу</Link></p>
          </form>
        )}
      </AuthCard>
    </AuthLayout>
  );
}
