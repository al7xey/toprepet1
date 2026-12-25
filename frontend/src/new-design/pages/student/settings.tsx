import './settings.css';
import { passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { Avatar, Button, Card, ConfirmDialog, FilePick, FormError, NavigationRow, PageHeader, PasswordField, SelectField, TextField, useToast } from '../../ui';

const accountNameLimit = 120; // MePatchIn.name
const longAccountName = (name: string) => Array.from(name.trim()).length > accountNameLimit
  ? `Имя должно быть не длиннее ${accountNameLimit} символов` : undefined;

const ZONES = [
  { value: 'Europe/Kaliningrad', label: 'Калининград (МСК−1)' },
  { value: 'Europe/Moscow', label: 'Москва (МСК)' },
  { value: 'Europe/Samara', label: 'Самара (МСК+1)' },
  { value: 'Asia/Yekaterinburg', label: 'Екатеринбург (МСК+2)' },
  { value: 'Asia/Omsk', label: 'Омск (МСК+3)' },
  { value: 'Asia/Novosibirsk', label: 'Новосибирск (МСК+4)' },
  { value: 'Asia/Krasnoyarsk', label: 'Красноярск (МСК+4)' },
  { value: 'Asia/Irkutsk', label: 'Иркутск (МСК+5)' },
  { value: 'Asia/Yakutsk', label: 'Якутск (МСК+6)' },
  { value: 'Asia/Vladivostok', label: 'Владивосток (МСК+7)' },
  { value: 'Asia/Magadan', label: 'Магадан (МСК+8)' },
  { value: 'Asia/Kamchatka', label: 'Камчатка (МСК+9)' },
];

function accountTimeZones(saved: string | undefined, draft: string, entry: string) {
  // Keep the server value, unsaved draft and the zone at the start of this
  // edit available. A slow response can change the server value while a
  // person is comparing it against the previous, non-listed IANA zone.
  const extras = [...new Set([saved, draft, entry].filter((zone): zone is string =>
    !!zone && !ZONES.some(item => item.value === zone)))];
  if (!extras.length) return ZONES;
  return [...ZONES, ...extras.map(value => {
    let label = value;
    try {
      const localName = new Intl.DateTimeFormat('ru-RU', { timeZone: value, timeZoneName: 'shortGeneric' })
        .formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value;
      if (localName && localName !== value) label = localName + ' · ' + value;
    } catch { /* Older browsers can lack a server-supported zone; show the original name. */ }
    return { value, label };
  })];
}

type View = 'menu' | 'data' | 'password' | 'privacy';

/** Настройки: отдельная страница. Фото, личные данные, пароль и выход. */
export function SettingsView({ role }: { role: 'student' | 'tutor' }) {
  const { user, patchUserSettings, logout } = useSession();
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
  const activeLocation = useRef<string | null>(null);
  useLayoutEffect(() => {
    activeLocation.current = location.key;
    return () => { activeLocation.current = null; };
  }, [location.key]);
  const [confirmExit, setConfirmExit] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'Europe/Moscow');
  const [entryTimezone, setEntryTimezone] = useState(user?.timezone ?? 'Europe/Moscow');
  const zoneOptions = useMemo(() => accountTimeZones(user?.timezone, timezone, entryTimezone), [user?.timezone, timezone, entryTimezone]);
  const [nameError, setNameError] = useState<string | undefined>();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [passwordError, setPasswordError] = useState<{ current?: string; next?: string }>({});
  const editVersion = useRef(0);
  const photoStatus = useRef<'ready' | 'pending' | 'error'>('ready');
  const passwordErrorBox = useRef<HTMLDivElement>(null);
  const passwordSubmit = useRef<{ key: string; form: HTMLFormElement; origin: Element | null } | null>(null);
  const save = useMutation((input: { name: string; timezone: string }) => api.updateMe(input));
  const photo = useMutation((file: File) => api.uploadMyPhoto(file));
  const password = useMutation((input: { current: string; password: string }) => api.changePassword(input).then(() => true));
  const profileTo = role === 'tutor' ? '/tutor/account' : '/me/account';

  const wrongCurrentPassword = password.error === 'Текущий пароль указан неверно';
  useLayoutEffect(() => {
    const request = passwordSubmit.current;
    if (!password.error || !request || request.key !== location.key || !request.form.isConnected) return;
    if (document.activeElement !== request.origin && document.activeElement !== document.body) return;
    if (wrongCurrentPassword) {
      const field = request.form.querySelector<HTMLInputElement>('[name="current-password"]');
      field?.focus();
      field?.select();
    } else passwordErrorBox.current?.focus();
  }, [location.key, password.error, wrongCurrentPassword]);

  const openData = () => {
    setName(user?.name ?? ''); setTimezone(user?.timezone ?? 'Europe/Moscow'); setEntryTimezone(user?.timezone ?? 'Europe/Moscow');
    setNameError(undefined); save.reset(); photo.reset();
    if (photoStatus.current !== 'pending') photoStatus.current = 'ready';
    setView('data');
  };
  const touchData = () => { editVersion.current += 1; save.reset(); };
  const openPassword = () => { password.reset(); setCurrent(''); setNext(''); setPasswordError({}); setView('password'); };
  const submitData = async (form: HTMLFormElement) => {
    const problem = !name.trim() ? 'Введите имя' : longAccountName(name);
    if (problem) {
      setNameError(problem);
      const field = form.querySelector<HTMLInputElement>('[name="name"]');
      field?.focus({ preventScroll: true });
      // Keep the label, field and validation together after the message is rendered.
      // Focusing an already active input does not reveal it after a user scroll.
      requestAnimationFrame(() => {
        if (!field?.isConnected || document.activeElement !== field) return;
        const row = field.closest('.trk-field') ?? field;
        const bounds = row.getBoundingClientRect();
        const viewport = window.visualViewport;
        const top = viewport?.offsetTop ?? 0;
        const dock = row.closest('.trk-app')?.querySelector(':scope > .trk-tabbar')?.getBoundingClientRect();
        const bottom = Math.min(top + (viewport?.height ?? window.innerHeight), dock?.height ? dock.top : Infinity);
        if (bounds.top < top + 8 || bounds.bottom > bottom - 8) row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      });
      return;
    }
    setNameError(undefined);
    const version = editVersion.current;
    const updated = await save.run({ name: name.trim(), timezone });
    if (!updated || updated.id !== user?.id) return;
    patchUserSettings(updated.id, { name: updated.name, timezone: updated.timezone });
    if (activeLocation.current !== location.key) return;
    if (editVersion.current !== version) {
      toast('Отправленная версия сохранена. Новые правки ещё не сохранены.', 'info');
      return;
    }
    toast('Изменения сохранены');
    // Do not hide an unfinished upload or its error by closing the editor.
    if (photoStatus.current === 'ready') closeEdit();
  };
  const changePhoto = async (file: File) => {
    if (photoStatus.current === 'pending') return;
    photoStatus.current = 'pending';
    const updated = await photo.run(file);
    photoStatus.current = updated ? 'ready' : 'error';
    if (!updated || updated.id !== user?.id) return;
    patchUserSettings(updated.id, { photo: updated.photo });
    if (activeLocation.current === location.key) toast('Фото обновлено');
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
    if (password.pending) return;
    passwordSubmit.current = { key: location.key, form, origin: document.activeElement };
    if (await password.run({ current, password: next }) && activeLocation.current === location.key) {
      setCurrent(''); setNext(''); toast('Пароль изменён'); setView('menu');
    }
  };
  const exit = useMutation(() => logout());

  if (view === 'privacy') return <DataControls key={user?.id} role={role} onBack={() => setView('menu')} />;
  if (view === 'data') {
    return (
      <AppLayout role={role} narrow>
        <PageHeader title="Личные данные" back={{ onClick: closeEdit, label: 'Назад' }} />
        <Card as="section" pad="sm">
          <div className="trk-account-photo-row">
            <div className="trk-settings-who">
              <Avatar name={user?.name ?? '•'} photo={user?.photo} size={64} />
              <FilePick accept="image/*" round="edit" icon="pen" loading={photo.pending} onPick={(file) => void changePhoto(file)}>Изменить фото</FilePick>
            </div>
            <div>
              <h2 className="trk-cardtitle">Фото профиля</h2>
              <p className="sm muted">Сохраняется сразу после выбора</p>
            </div>
          </div>
          <FormError error={photo.error} />
        </Card>
        <Card>
          <form className="trk-form" onSubmit={(event) => { event.preventDefault(); void submitData(event.currentTarget); }}>
            <TextField label="Имя" name="name" value={name} onChange={(e) => { setName(e.target.value); setNameError(longAccountName(e.target.value)); touchData(); }} error={nameError} autoComplete="name" />
            <div className="trk-account-email">
              <label className="label" htmlFor="account-login-email">Почта для входа</label>
              <input id="account-login-email" type="text" readOnly value={user?.email ?? ''} aria-describedby="account-email-note" />
              <span className="sm muted" id="account-email-note">Изменить нельзя</span>
            </div>
            <SelectField id="account-timezone" aria-describedby="account-timezone-hint" label="Часовой пояс" value={timezone} onChange={(e) => { setTimezone(e.target.value); touchData(); }} options={zoneOptions} hint="Время уроков указано по Москве (МСК)." />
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
            <PasswordField label="Текущий пароль" name="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setPasswordError((errors) => ({ ...errors, current: undefined })); password.reset(); }} error={passwordError.current} autoComplete="current-password" readOnly={password.pending}
              {...(wrongCurrentPassword ? { 'aria-invalid': true as const, 'aria-describedby': 'account-password-error' } : {})} />
            <PasswordField label="Новый пароль" name="new-password" value={next} onChange={(e) => { setNext(e.target.value); setPasswordError((errors) => ({ ...errors, next: undefined })); password.reset(); }} error={passwordError.next} autoComplete="new-password" readOnly={password.pending} />
            {password.error && <div id="account-password-error" tabIndex={-1} ref={passwordErrorBox}><FormError error={password.error} /></div>}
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
      <div className="trk-form">
        <PasswordField label="Текущий пароль" autoComplete="current-password" noStrength value={password}
          error={passwordTooLong(password) ? passwordLengthMessage : undefined}
          onChange={(e) => setPassword(e.target.value)} />
        {api.mode === 'mock' && <p className="sm muted">Демо: обращения остаются в этом браузере.</p>}
      </div>
      <Card as="section" pad="sm">
        <div className="trk-form">
          <h2 className="trk-cardtitle">Копия данных</h2>
          <p>Это не полная выгрузка: только основные данные аккаунта. Без переписки, истории уроков, документов и чужих данных.</p>
          <details>
            <summary>Что входит в файл</summary>
            <p className="sm muted">В JSON также входят ответы при настройке и отметка о принятии правил, если она есть.</p>
          </details>
          <FormError error={download.error} />
          <Button variant="line" disabled={!canSend} loading={download.pending} onClick={() => void exportData()}>Скачать основные данные</Button>
        </div>
      </Card>
      <Card as="section" pad="sm">
        <div className="trk-form">
          <h2 className="trk-cardtitle">Удаление аккаунта</h2>
          <p>Отправка запроса не удаляет аккаунт сразу. Подтверждённые занятия нужно провести или отменить.</p>
          <details>
            <summary>Что будет после запроса</summary>
            <p className="sm muted">Вы получите номер запроса.</p>
            {role === 'tutor' && <p className="sm muted">Чтобы только приостановить показ, откройте <Link to="/tutor/profile">«Моя анкета»</Link>. Скрытие анкеты не удаляет аккаунт.</p>}
          </details>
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
