import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { Avatar, Button, Card, ConfirmDialog, FilePick, FormError, NavigationRow, PageHeader, PasswordField, SelectField, TextField, useToast } from '../../ui';

const ZONES = [
  { value: 'Europe/Kaliningrad', label: 'Калининград (МСК−1)' },
  { value: 'Europe/Moscow', label: 'Москва (МСК)' },
  { value: 'Europe/Samara', label: 'Самара (МСК+1)' },
  { value: 'Asia/Yekaterinburg', label: 'Екатеринбург (МСК+2)' },
  { value: 'Asia/Omsk', label: 'Омск (МСК+3)' },
  { value: 'Asia/Novosibirsk', label: 'Новосибирск (МСК+4)' },
  { value: 'Asia/Krasnoyarsk', label: 'Красноярск (МСК+4)' },
  { value: 'Asia/Irkutsk', label: 'Иркутск (МСК+5)' },
  { value: 'Asia/Vladivostok', label: 'Владивосток (МСК+7)' },
];

type View = 'menu' | 'data' | 'password' | 'privacy';

/** Настройки: отдельная страница. Фото, личные данные, пароль и выход. */
export function SettingsView({ role }: { role: 'student' | 'tutor' }) {
  const { user, setUser, logout } = useSession();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const from = (location.state as { from?: string } | null)?.from;
  const editReturn = from?.startsWith('/') && !from.startsWith('//') ? from : location.pathname;
  const section = params.get('section');
  const view: View = section === 'data' || section === 'password' || section === 'privacy' ? section : 'menu';
  const setView = (next: View) => setParams(next === 'menu' ? {} : { section: next }, { replace: true, state: { from: location.pathname } });
  const closeEdit = () => { void navigate(editReturn, { replace: true }); };
  const [confirmExit, setConfirmExit] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'Europe/Moscow');
  const [nameError, setNameError] = useState<string | undefined>();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [passwordError, setPasswordError] = useState<{ current?: string; next?: string }>({});
  const save = useMutation((input: { name: string; timezone: string }) => api.updateMe(input));
  const photo = useMutation((file: File) => api.uploadMyPhoto(file));
  const password = useMutation((input: { current: string; password: string }) => api.changePassword(input).then(() => true));
  const profileTo = role === 'tutor' ? '/tutor/account' : '/me/account';

  const openData = () => { setName(user?.name ?? ''); setTimezone(user?.timezone ?? 'Europe/Moscow'); setNameError(undefined); save.reset(); photo.reset(); setView('data'); };
  const openPassword = () => { password.reset(); setCurrent(''); setNext(''); setPasswordError({}); setView('password'); };
  const submitData = async (form: HTMLFormElement) => {
    if (!name.trim()) {
      setNameError('Введите имя');
      form.querySelector<HTMLInputElement>('[name="name"]')?.focus();
      return;
    }
    setNameError(undefined);
    const updated = await save.run({ name: name.trim(), timezone });
    if (updated) { setUser(updated); toast('Изменения сохранены'); closeEdit(); }
  };
  const changePhoto = async (file: File) => {
    const updated = await photo.run(file);
    if (updated) { setUser(updated); toast('Фото обновлено'); }
  };
  const submitPassword = async (form: HTMLFormElement) => {
    const found: { current?: string; next?: string } = {};
    if (!current) found.current = 'Введите текущий пароль';
    else if (passwordTooLong(current)) found.current = passwordLengthMessage;
    if (!next) found.next = 'Введите новый пароль';
    else if (passwordTooLong(next)) found.next = passwordLengthMessage;
    setPasswordError(found);
    if (found.current || found.next) {
      const field = found.current ? 'current-password' : 'new-password';
      form.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
      return;
    }
    if (await password.run({ current, password: next })) { setCurrent(''); setNext(''); toast('Пароль изменён'); setView('menu'); }
  };
  const exit = useMutation(() => logout());

  if (view === 'privacy') return <DataControls key={user?.id} role={role} onBack={() => setView('menu')} />;
  if (view === 'data') {
    return (
      <AppLayout role={role} narrow>
        <PageHeader title="Личные данные" back={{ onClick: closeEdit, label: 'Назад' }} />
        <Card>
          <form className="trk-form" onSubmit={(event) => { event.preventDefault(); void submitData(event.currentTarget); }}>
            <div className="trk-settings-who">
              <Avatar name={user?.name ?? '•'} photo={user?.photo} size={64} />
              <FilePick accept="image/*" round="edit" icon="pen" loading={photo.pending} onPick={(file) => void changePhoto(file)}>Изменить фото</FilePick>
            </div>
            <FormError error={photo.error} />
            <TextField label="Имя" name="name" value={name} onChange={(e) => { setName(e.target.value); setNameError(undefined); save.reset(); }} error={nameError} autoComplete="name" />
            <TextField label="Почта" value={user?.email ?? ''} readOnly hint="Почту изменить нельзя: она нужна для входа" />
            <SelectField id="account-timezone" aria-describedby="account-timezone-hint" label="Часовой пояс" value={timezone} onChange={(e) => setTimezone(e.target.value)} options={ZONES} hint="Время уроков указано по Москве (МСК)." />
            <FormError error={save.error} />
            <Button type="submit" size="lg" block loading={save.pending}>Сохранить</Button>
          </form>
        </Card>
      </AppLayout>
    );
  }
  if (view === 'password') {
    return (
      <AppLayout role={role} narrow>
        <PageHeader title="Смена пароля" back={{ onClick: () => setView('menu'), label: 'Назад к настройкам' }} />
        <Card>
          <form className="trk-form" onSubmit={(event) => { event.preventDefault(); void submitPassword(event.currentTarget); }}>
            <PasswordField label="Текущий пароль" name="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setPasswordError((errors) => ({ ...errors, current: undefined })); password.reset(); }} error={passwordError.current} autoComplete="current-password" />
            <PasswordField label="Новый пароль" name="new-password" value={next} onChange={(e) => { setNext(e.target.value); setPasswordError((errors) => ({ ...errors, next: undefined })); password.reset(); }} error={passwordError.next} autoComplete="new-password" />
            <FormError error={password.error} />
            <Button type="submit" size="lg" block loading={password.pending}>Сменить пароль</Button>
          </form>
        </Card>
      </AppLayout>
    );
  }
  return (
    <AppLayout role={role} narrow>
      <PageHeader title="Настройки" back={{ to: profileTo, label: 'Профиль' }} />
      <section className="trk-settings-group" aria-labelledby="account-settings-title">
        <h2 className="trk-cardtitle" id="account-settings-title">Аккаунт</h2>
        <div className="trk-profile-sections">
          <NavigationRow icon="pen" onClick={openData}>Личные данные</NavigationRow>
          <NavigationRow icon="lock" onClick={openPassword}>Сменить пароль</NavigationRow>
          <NavigationRow icon="shield" onClick={() => setView('privacy')}>Управление данными</NavigationRow>
        </div>
      </section>
      <Button variant="line" onClick={() => { exit.reset(); setConfirmExit(true); }}>Выйти</Button>
      <ConfirmDialog open={confirmExit} onClose={() => setConfirmExit(false)} onConfirm={() => { void exit.run(); }} title="Выйти из аккаунта?" text="Чтобы войти снова, понадобятся почта и пароль." confirmLabel="Выйти" pending={exit.pending} error={exit.error} />
    </AppLayout>
  );
}

function DataControls({ role, onBack }: { role: 'student' | 'tutor'; onBack: () => void }) {
  const toast = useToast();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState(false);
  const receiptQuery = useQuery('account-deletion', () => api.getAccountDeletionRequest());
  const [submittedReceipt, setSubmittedReceipt] = useState('');
  const receiptRef = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (!submittedReceipt) return;
    // Wait until the dialog releases its focus trap and background lock.
    const frame = requestAnimationFrame(() => receiptRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [submittedReceipt]);
  const receipt = submittedReceipt || receiptQuery.data?.requestId;
  const download = useMutation((value: string) => api.exportBasicAccount(value));
  const deletion = useMutation((value: string) => api.requestAccountDeletion(value));
  const canSend = !!password && !passwordTooLong(password) && !download.pending && !deletion.pending;
  const exportData = async () => {
    const data = await download.run(password);
    if (!data) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.download = 'toprepet-account.json';
    anchor.href = url;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setPassword('');
    toast('Файл подготовлен');
  };
  const submitDeletion = async () => {
    const result = await deletion.run(password);
    if (result) { setSubmittedReceipt(result.requestId); setConfirm(false); setPassword(''); }
  };
  return (
    <AppLayout role={role} narrow>
      <PageHeader title="Управление данными" titleRef={titleRef} back={{ onClick: onBack, label: 'Назад к настройкам' }} />
      <Card>
        <div className="trk-form">
          {api.mode === 'mock' && <p className="sm muted">Демо: обращения остаются в этом браузере.</p>}
          <PasswordField label="Текущий пароль" autoComplete="current-password" noStrength value={password}
            error={passwordTooLong(password) ? passwordLengthMessage : undefined}
            onChange={(e) => setPassword(e.target.value)} />
          <p>В файле только основные данные аккаунта, ответы при настройке и отметка о принятии правил, если она есть. Это не полная выгрузка: в файле нет переписки, истории уроков, документов и данных других людей.</p>
          <FormError error={download.error} />
          <Button variant="line" disabled={!canSend} loading={download.pending} onClick={() => void exportData()}>Скачать основные данные</Button>
          {role === 'tutor' && <p>Если хотите только приостановить показ, откройте <Link to="/tutor/profile">«Моя анкета»</Link>. Скрытие анкеты не удаляет аккаунт.</p>}
          <p>Можно отправить запрос на удаление аккаунта и получить его номер. Отправка запроса не удаляет аккаунт сразу. Уже подтверждённые занятия нужно провести или отменить.</p>
          {receipt ? <output ref={receiptRef} tabIndex={-1}>Запрос принят. Номер: {receipt}</output> : <>
            {receiptQuery.loading && <output className="sm muted">Проверяем, есть ли ранее отправленный запрос…</output>}
            {receiptQuery.error && <div>
              <output className="sm muted">Не удалось проверить ранее отправленный запрос.</output>
              <Button variant="line" onClick={() => {
                // The retry button disappears as soon as the lookup begins.
                titleRef.current?.focus({ preventScroll: true });
                titleRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
                receiptQuery.reload();
              }}>Проверить ещё раз</Button>
            </div>}
            <Button variant="line" disabled={!canSend || receiptQuery.loading} onClick={() => { deletion.reset(); setConfirm(true); }}>Запросить удаление аккаунта</Button>
          </>}
        </div>
      </Card>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => { void submitDeletion(); }}
        title="Запросить удаление аккаунта?" text="Сервис зарегистрирует запрос. Аккаунт не будет удалён сразу."
        confirmLabel="Отправить запрос" pending={deletion.pending} error={deletion.error} />
    </AppLayout>
  );
}

export default function SettingsPage() {
  return <SettingsView role="student" />;
}
