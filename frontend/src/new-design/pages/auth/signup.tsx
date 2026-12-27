import { useCredentialFormReady } from '../../../shared/lib/use-credential-form';
import { SIGNUP_TERMS_VERSION } from '../../lib/signup-terms';
import { newPasswordError, newPasswordHint } from '../../lib/password';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation } from '../../api/hooks';
import type { Role } from '../../api/types';
import { useSession } from '../../api/session';
import { safeNext } from '../../lib/safeNext';
import '../../ux-public-paths.css';
import { AuthLayout } from '../../layout/layouts';
import { Button, Tabs, Checkbox, PageHeader, PasswordField, TextField } from '../../ui';
import { AuthCard, AuthSubmissionError, emailValid, focusFirstAuthError } from './shared';
import { resumeBookingState } from '../../lib/catalog-return';
import { afterSignup, authPath, needsEmailVerification, recoveryLinks } from './navigation';

type SignupRole = Exclude<Role, 'admin'>;

/** Регистрация ученика или репетитора. Роль можно передать ссылкой: /signup?role=tutor. */
export default function SignupPage() {
  const [params] = useSearchParams();
  const next = params.get('next');
  const { state } = useLocation();
  const recovery = recoveryLinks(next, state);
  const { user, setUser } = useSession();
  const [role, setRole] = useState<SignupRole>(() => {
    const requestedRole = params.get('role');
    if (requestedRole === 'student' || requestedRole === 'tutor') return requestedRole;
    if (state?.signupRole === 'tutor') return 'tutor';
    // The public Pro card leads through login to signup. Preserve that intent
    // as the initial selection, not as a grant of rights or a locked role.
    const destination = new URL(safeNext(next, '/'), 'https://toprepet.invalid');
    return destination.pathname === '/account/subscription' && destination.searchParams.get('product') === 'pro' ? 'tutor' : 'student';
  });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [agree, setAgree] = useState(false);
  const ready = useCredentialFormReady();
  const consentErrorId = useId();
  const [sentAt, setSentAt] = useState(0);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; repeat?: string; agree?: string }>({});
  // ошибка поля уходит, как только человек начал её исправлять
  const field = (key: keyof typeof errors, set: (value: string) => void) => (event: { target: { value: string } }) => {
    const value = event.target.value;
    set(value);
    signup.reset();
    setErrors(current => {
      if (key === 'password' && repeat === value && current.repeat) return { ...current, password: undefined, repeat: undefined };
      return current[key] ? { ...current, [key]: undefined } : current;
    });
  };
  const submittedFrom = useRef<Element | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const signup = useMutation(async (input: Parameters<typeof api.signup>[0]) => {
    try { return await api.signup(input); }
    catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_password') {
        const found = { password: error.message };
        flushSync(() => setErrors(found));
        const active = document.activeElement;
        if (form.current && (active === submittedFrom.current || active === document.body)) focusFirstAuthError(form.current, found);
        return null;
      }
      if (error instanceof ApiError) throw error;
      throw new ApiError('Не удалось создать аккаунт. Проверьте соединение и попробуйте ещё раз.', 0);
    }
  });

  if (user) return needsEmailVerification(user)
    ? <Navigate to={authPath('/verify-email', next)} state={{ ...(user.role === 'student' ? recovery.state : undefined), ...(sentAt ? { sentAt, userId: user.id } : {}) }} replace />
    : <Navigate to={afterSignup(user, next)} state={user.role === 'student' ? resumeBookingState(state, afterSignup(user, next)) : undefined} replace />;

  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready || signup.pending) return;
    const nameLength = Array.from(name.trim()).length;
    const found = {
      name: !nameLength ? 'Введите имя' : nameLength < 2 ? 'В имени нужно хотя бы два символа' : nameLength > 120 ? 'Имя должно быть не длиннее 120 символов' : undefined,
      email: emailValid(email) ? undefined : 'Введите почту, например name@mail.ru',
      password: newPasswordError(password),
      repeat: repeat === password ? undefined : !repeat ? 'Повторите пароль' : 'Пароли не совпадают',
      agree: agree ? undefined : 'Нужно согласие, чтобы создать аккаунт',
    };
    if (Object.values(found).some(Boolean)) {
      // Render aria-describedby before focusing, in the same user gesture on iOS.
      flushSync(() => setErrors(found));
      focusFirstAuthError(e.currentTarget, found);
      return;
    }
    setErrors({});
    submittedFrom.current = document.activeElement;
    const created = await signup.run({ role, name: name.trim(), email: email.trim(), password, termsVersion: SIGNUP_TERMS_VERSION });
    if (created) {
      // Django sends the first message on signup, but not when an existing user logs in.
      if (needsEmailVerification(created)) setSentAt(Date.now());
      setUser(created);
    }
  };

  return (
    <AuthLayout hideSignIn>
      <PageHeader title="Регистрация" />
      <AuthCard>
        <form ref={form} className="trk-form p-auth-signup-form" method="post" onSubmit={submit} noValidate>
          <fieldset className="p-auth-role-switch" disabled={signup.pending} aria-label="Роль аккаунта">
            <Tabs<SignupRole> wide value={role} onChange={setRole} items={[
              { value: 'student', label: 'Хочу учиться' },
              { value: 'tutor', label: 'Хочу преподавать' },
            ]} />
          </fieldset>
          <div className="p-auth-signup-fields">
            <TextField readOnly={!ready || signup.pending} label="Имя" name="name" autoComplete="given-name" value={name} onChange={field('name', setName)} error={errors.name} />
            <TextField readOnly={!ready || signup.pending} label="Почта" type="email" name="email" autoComplete="email" inputMode="email" placeholder="name@mail.ru" value={email} onChange={field('email', setEmail)} error={errors.email} />
            <PasswordField readOnly={!ready || signup.pending} noStrength label="Пароль" hint={newPasswordHint} name="password" autoComplete="new-password" placeholder="Введите пароль" value={password} onChange={field('password', setPassword)} error={errors.password} />
            <PasswordField readOnly={!ready || signup.pending} label="Повторите пароль" name="repeat" noStrength autoComplete="new-password" placeholder="Ещё раз" value={repeat} onChange={field('repeat', setRepeat)} error={errors.repeat} />
          </div>
          <div className="p-auth-agreement">
            <div className="p-auth-agreement-line">
              <Checkbox checked={agree} name="agree" disabled={!ready || signup.pending} aria-invalid={errors.agree ? true : undefined}
                aria-describedby={errors.agree ? consentErrorId : undefined}
                onChange={(v) => { setAgree(v); setErrors((c) => (c.agree ? { ...c, agree: undefined } : c)); }}>
                Принимаю правила регистрации
              </Checkbox>
              <Link aria-label="Читать правила регистрации" className="p-auth-inline-link" to="/legal/terms/#registration-data" target="_blank" rel="noopener noreferrer">Читать</Link>
            </div>
            {errors.agree && <span className="trk-error" id={consentErrorId}>{errors.agree}</span>}
          </div>
          <AuthSubmissionError error={signup.error} submittedFrom={submittedFrom} />
          <Button className="trk-contact-action" type="submit" size="lg" block disabled={!ready} loading={signup.pending}>Создать аккаунт</Button>
        </form>
        <p className="muted trk-auth-foot">Уже есть аккаунт? <Link className="p-auth-inline-link" to={authPath('/login', next)} state={{ ...recovery.state, signupRole: role }}>Войти</Link></p>
      </AuthCard>
    </AuthLayout>
  );
}
