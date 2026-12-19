import { useCredentialFormReady } from '../../../shared/lib/use-credential-form';
import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import { AuthLayout } from '../../layout/layouts';
import { Button, FormError, Icon, PageHeader, PasswordField, TextField, useToast } from '../../ui';
import { recoveryLinks } from './navigation';
import { AuthCard, emailValid, focusFirstAuthError } from './shared';

/** Сброс пароля: письмо со ссылкой, по ссылке (?token=) — форма нового пароля. Не раскрываем, есть ли такая почта в сервисе. */
export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  const token = params.get('token');
  const links = recoveryLinks(params.get('next'), state);
  return token ? <NewPasswordPage token={token} links={links} /> : <RequestPage links={links} />;
}

type RecoveryLinks = ReturnType<typeof recoveryLinks>;

function NewPasswordPage({ token, links }: { token: string; links: RecoveryLinks }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const ready = useCredentialFormReady();
  const [error, setError] = useState<string | undefined>();
  const confirm = useMutation(async (value: string) => { await api.confirmPasswordReset(token, value); return true; });
  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready) return;
    const message = !password ? 'Введите пароль' : passwordTooLong(password) ? passwordLengthMessage : undefined;
    if (message) {
      flushSync(() => setError(message));
      focusFirstAuthError(e.currentTarget, { 'new-password': message });
      return;
    }
    setError(undefined);
    if (await confirm.run(password)) {
      toast('Пароль изменён. Войдите с новым паролем');
      void navigate(links.login, { replace: true, state: links.state });
    }
  };
  return (
    <AuthLayout>
      <PageHeader title="Новый пароль" center />
      <AuthCard>
        <form className="trk-form" method="post" onSubmit={submit} noValidate>
          <PasswordField readOnly={!ready || confirm.pending} label="Новый пароль" name="new-password" autoComplete="new-password"
            value={password} onChange={(e) => { setPassword(e.target.value); setError(undefined); }} error={error} />
          <FormError error={confirm.error} />
          <Button type="submit" size="lg" block disabled={!ready} loading={confirm.pending}>Сохранить пароль</Button>
          <p className="muted trk-auth-foot"><Link className="acc" to={links.reset} state={links.state}>Запросить новую ссылку</Link></p>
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
    if (!ready) return;
    const address = email.trim();
    if (!emailValid(address)) {
      const message = 'Введите почту, например name@mail.ru';
      flushSync(() => setError(message));
      focusFirstAuthError(e.currentTarget, { email: message });
      return;
    }
    setError(undefined);
    if (await reset.run(address)) setSentEmail(address);
  };

  return (
    <AuthLayout>
      <PageHeader title="Сброс пароля" center />
      <AuthCard>
        {sentEmail ? (
          <section className="p-auth-reset-result" aria-labelledby={titleId}>
            <span className="p-auth-reset-icon" aria-hidden="true"><Icon name="send" size={25} /></span>
            <h2 id={titleId} ref={title} tabIndex={-1}>Проверьте почту</h2>
            <p>Если аккаунт с адресом <b className="p-auth-email">{sentEmail}</b> есть, мы отправим ссылку для нового пароля. Проверьте и папку «Спам».</p>
            <div className="p-auth-reset-actions">
              <Button to={links.login} state={links.state} size="lg" block>Вернуться ко входу</Button>
              <Button variant="line" size="lg" block onClick={() => { edit.current = true; setEmail(sentEmail); setSentEmail(null); }}>Изменить почту</Button>
            </div>
          </section>
        ) : (
          <form ref={form} className="trk-form" method="post" onSubmit={submit} noValidate>
            <TextField readOnly={!ready || reset.pending} label="Почта" type="email" name="email" autoComplete="email" inputMode="email" placeholder="name@mail.ru"
              value={email} onChange={(e) => { setEmail(e.target.value); setError(undefined); if (reset.error) reset.reset(); }} error={error} />
            <FormError error={reset.error} />
            <Button type="submit" size="lg" block disabled={!ready} loading={reset.pending}>Отправить ссылку</Button>
            <p className="muted trk-auth-foot"><Link className="acc" to={links.login} state={links.state}>Вернуться ко входу</Link></p>
          </form>
        )}
      </AuthCard>
    </AuthLayout>
  );
}
