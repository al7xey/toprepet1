import './settings.css';
import { DisclosureSummary } from '../../ui/disclosure';
import { newPasswordError, newPasswordHint, passwordLengthMessage, passwordTooLong } from '../../lib/password';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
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
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const extras = [...new Set([saved, draft, entry, device].filter((zone): zone is string =>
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
type DataIntent = { owner: string; input: { name: string; timezone: string }; version: number };
type PhotoIntent = { owner: string; previous: string | null };
const uncertainWrite = (reason: unknown) => !(reason instanceof ApiError) || reason.status === 408 || reason.status >= 500;
async function readOwnProfile(owner: string) {
  try { const current = await api.me(); return current?.id === owner ? current : null; }
  catch { return null; }
}

/** Настройки: отдельная страница. Фото, личные данные, пароль и выход. */
export function SettingsView({ role }: { role: 'student' | 'tutor' }) {
  const { user, patchUserSettings, logout } = useSession();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const editState=location.state as {from?:string;editFrom?:string}|null;
  const from = editState?.editFrom ?? editState?.from;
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
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'Europe/Moscow');
  const dataDirty = name.trim()!==(user?.name??'').trim() || timezone!==(user?.timezone??'Europe/Moscow');
  const [entryTimezone, setEntryTimezone] = useState(user?.timezone ?? 'Europe/Moscow');
  const zoneOptions = useMemo(() => accountTimeZones(user?.timezone, timezone, entryTimezone), [user?.timezone, timezone, entryTimezone]);
  const [nameError, setNameError] = useState<string | undefined>();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [passwordError, setPasswordError] = useState<{ current?: string; next?: string }>({});
  const [passwordUnknown, setPasswordUnknown] = useState(false);
  const [dataUnknown, setDataUnknown] = useState<DataIntent | null>(null);
  const [dataNotice, setDataNotice] = useState<string | null>(null);
  const [photoUnknown, setPhotoUnknown] = useState<PhotoIntent | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const editVersion = useRef(0);
  const photoStatus = useRef<'ready' | 'pending' | 'error' | 'unknown'>('ready');
  const passwordErrorBox = useRef<HTMLDivElement>(null);
  const passwordSubmit = useRef<{ key: string; form: HTMLFormElement; origin: Element | null } | null>(null);
  const save = useMutation(async (intent: DataIntent, check: boolean) => {
    if (!check) {
      try {
        const actual = await api.updateMe(intent.input);
        if (actual?.id === intent.owner) return { actual, recovered: false };
      } catch (reason) { if (!uncertainWrite(reason)) throw reason; }
    }
    // A reply may be lost after the write. Read the actual account without replaying it.
    return { actual: await readOwnProfile(intent.owner), recovered: true };
  });
  const photo = useMutation(async (intent: PhotoIntent, file?: File) => {
    if (file) {
      try {
        const actual = await api.uploadMyPhoto(file);
        if (actual?.id === intent.owner) return { actual, recovered: false };
      } catch (reason) { if (!uncertainWrite(reason)) throw reason; }
    }
    return { actual: await readOwnProfile(intent.owner), recovered: true };
  });
  const password = useMutation(async (input: { current: string; password: string }) => {
    try { await api.changePassword(input); return 'confirmed' as const; }
    catch (reason) {
      if (!uncertainWrite(reason)) throw reason;
      // Neither session status nor a second password submission proves a lost change response.
      return 'unknown' as const;
    }
  });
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
    if (!dataUnknown) {
      setName(user?.name ?? ''); setTimezone(user?.timezone ?? 'Europe/Moscow'); setEntryTimezone(user?.timezone ?? 'Europe/Moscow');
      setDataNotice(null);
    }
    setNameError(undefined); save.reset(); photo.reset();
    if (photoStatus.current !== 'pending' && photoStatus.current !== 'unknown') { photoStatus.current = 'ready'; setPhotoNotice(null); }
    setView('data');
  };
  const touchData = () => { editVersion.current += 1; save.reset(); setDataNotice(null); };
  const openPassword = () => { password.reset(); setCurrent(''); setNext(''); setPasswordError({}); setView('password'); };
  const finishData = async (intent: DataIntent, check: boolean) => {
    if (save.pending) return;
    const visit = location.key;
    setDataNotice(null);
    const result = await save.run(intent, check);
    if (!result) return;
    if (!result.actual) { setDataUnknown(intent); return; }
    setDataUnknown(null);
    const actual = result.actual;
    patchUserSettings(actual.id, { name: actual.name, timezone: actual.timezone });
    if (activeLocation.current !== visit) return;
    if (result.recovered && (actual.name !== intent.input.name || actual.timezone !== intent.input.timezone)) {
      setDataNotice('Изменение не подтверждено. Проверьте данные перед сохранением.');
      return;
    }
    if (editVersion.current !== intent.version) {
      toast('Отправленная версия сохранена. Новые правки ещё не сохранены.', 'info');
      return;
    }
    toast('Изменения сохранены');
    if (photoStatus.current === 'ready') closeEdit();
  };
  const submitData = async (form: HTMLFormElement) => {
    if (dataUnknown) { await finishData(dataUnknown, true); return; }
    if (!dataDirty) return;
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
    if (user) await finishData({ owner: user.id, input: { name: name.trim(), timezone }, version: editVersion.current }, false);
  };
  const finishPhoto = async (intent: PhotoIntent, file?: File) => {
    if (photoStatus.current === 'pending') return;
    const visit = location.key;
    photoStatus.current = 'pending';
    setPhotoNotice(null);
    const result = await photo.run(intent, file);
    if (!result) { photoStatus.current = 'error'; return; }
    if (!result.actual) { photoStatus.current = 'unknown'; setPhotoUnknown(intent); return; }
    setPhotoUnknown(null);
    const actual = result.actual;
    patchUserSettings(actual.id, { photo: actual.photo });
    if (result.recovered && (actual.photo ?? null) === intent.previous) {
      photoStatus.current = 'error'; setPhotoNotice('Загрузка не подтверждена.'); return;
    }
    photoStatus.current = 'ready';
    if (activeLocation.current === visit) toast(result.recovered ? 'Отображается актуальное фото' : 'Фото обновлено');
  };
  const changePhoto = async (file: File) => {
    if (!user || photoUnknown || photoStatus.current === 'pending') return;
    await finishPhoto({ owner: user.id, previous: user.photo ?? null }, file);
  };
  const submitPassword = async (form: HTMLFormElement) => {
    const found: { current?: string; next?: string } = {};
    if (!current) found.current = 'Введите текущий пароль';
    else if (passwordTooLong(current)) found.current = passwordLengthMessage;
    if (!next) found.next = 'Введите новый пароль';
    else found.next = newPasswordError(next);
    setPasswordError(found);
    if (found.current || found.next) {
      const field = found.current ? 'current-password' : 'new-password';
      form.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
      return;
    }
    if (password.pending) return;
    passwordSubmit.current = { key: location.key, form, origin: document.activeElement };
    const result = await password.run({ current, password: next });
    if (result) { setCurrent(''); setNext(''); setPasswordError({}); }
    if (result === 'unknown') { setPasswordUnknown(true); return; }
    if (result === 'confirmed' && activeLocation.current === location.key) { toast('Пароль изменён'); setView('menu'); }
  };
  const exit = useMutation(() => logout());

  if (view === 'privacy') return <DataControls key={user?.id} role={role} onBack={() => setView('menu')} />;
  if (view === 'data') {
    return (
      <AppLayout role={role} narrow>
        <PageHeader title="Личные данные" back={{ onClick: ()=>{if(dataDirty&&!save.pending&&!dataUnknown&&!photo.pending)setConfirmDiscard(true);else closeEdit();}, label: editReturn===profileTo?'Назад в профиль':'Назад' }} />
        <ConfirmDialog open={confirmDiscard} title="Выйти без сохранения?" text="Изменения имени и часового пояса не будут сохранены. Уже загруженное фото останется." confirmLabel="Выйти" onClose={()=>setConfirmDiscard(false)} onConfirm={()=>{setConfirmDiscard(false);closeEdit();}} />
        <Card as="section" pad="sm">
          <div className="trk-account-photo-row">
            <div className="trk-settings-who">
              <Avatar name={user?.name ?? '•'} photo={photoUnknown ? undefined : user?.photo} size={64} />
              <div className="trk-account-photo-text">
                <h2 className="trk-cardtitle">Фото профиля</h2>
                {!photoUnknown && <p className="sm muted">Сохраняется сразу после выбора</p>}
              </div>
              <FilePick accept="image/*" round="edit" icon="pen" loading={photo.pending} disabled={!!photoUnknown} onPick={(file) => void changePhoto(file)}>Изменить фото</FilePick>
            </div>
          </div>
          <FormError error={photoUnknown ? 'Не удалось проверить сохранение фото.' : photo.error ?? photoNotice} />
          {photoUnknown && <Button variant="line" loading={photo.pending} onClick={() => void finishPhoto(photoUnknown)}>Проверить фото</Button>}
        </Card>
        <Card>
          <form className="trk-form" onSubmit={(event) => { event.preventDefault(); void submitData(event.currentTarget); }}>
            <TextField label="Имя" name="name" value={name} onChange={(e) => { setName(e.target.value); setNameError(longAccountName(e.target.value)); touchData(); }} error={nameError} autoComplete="name" />
            <div className="trk-account-email">
              <label className="label" htmlFor="account-login-email">Почта для входа</label>
              <input id="account-login-email" type="text" readOnly value={user?.email ?? ''} aria-describedby="account-email-note" />
              <span className="sm muted" id="account-email-note">Изменить нельзя</span>
            </div>
            <SelectField id="account-timezone" aria-describedby="account-timezone-hint" label="Часовой пояс" value={timezone} onChange={(e) => { setTimezone(e.target.value); touchData(); }} options={zoneOptions} hint={role==='student'?'Выбирайте окошки по Москве (МСК); в деталях урока также покажем ваше местное время.':'Время уроков указано по Москве (МСК).'} />
            {role==='student'&&!ZONES.some(zone=>zone.value===timezone)&&<p className="sm muted student-timezone-selected">Выбрано: {zoneOptions.find(zone=>zone.value===timezone)?.label??timezone}</p>}
            <FormError error={dataUnknown ? 'Не удалось проверить сохранение.' : save.error ?? dataNotice} />
            <Button type="submit" size="lg" block disabled={!dataUnknown&&!dataDirty} loading={save.pending}>{dataUnknown ? 'Проверить сохранение' : 'Сохранить'}</Button>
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
          {passwordUnknown ? <div className="trk-form">
            <FormError error="Не удалось подтвердить смену пароля" />
            <p>Пароль мог измениться. Если не сможете войти, восстановите доступ.</p>
            <Button block onClick={() => setView('menu')}>К настройкам</Button>
            <Button block variant="line" to="/reset-password">Восстановить пароль</Button>
          </div> : <form className="trk-form" onSubmit={(event) => { event.preventDefault(); void submitPassword(event.currentTarget); }}>
            <PasswordField label="Текущий пароль" name="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setPasswordError((errors) => ({ ...errors, current: undefined })); password.reset(); }} error={passwordError.current} autoComplete="current-password" readOnly={password.pending}
              {...(wrongCurrentPassword ? { 'aria-invalid': true as const, 'aria-describedby': 'account-password-error' } : {})} />
            <PasswordField label="Новый пароль" name="new-password" hint={newPasswordHint} value={next} onChange={(e) => { setNext(e.target.value); setPasswordError((errors) => ({ ...errors, next: undefined })); password.reset(); }} error={passwordError.next} autoComplete="new-password" readOnly={password.pending} />
            {password.error && <div id="account-password-error" tabIndex={-1} ref={passwordErrorBox}><FormError error={password.error} /></div>}
            <Button type="submit" size="lg" block loading={password.pending}>Сменить пароль</Button>
          </form>}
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
  const [deletionUnknown,setDeletionUnknown]=useState(false);
  const deletionCheck=useMutation(async()=>api.getAccountDeletionRequest());
  const deletion = useMutation(async(value:string)=>{
    try{return await api.requestAccountDeletion(value)}
    catch(reason){
      if(!uncertainWrite(reason))throw reason;
      // The server can have registered the request before the response was lost.
      // Read the owner's receipt; don't send a duplicate request automatically.
      try {const actual=await api.getAccountDeletionRequest();if(actual)return actual;}
      catch {setDeletionUnknown(true);setConfirm(false);throw reason;}
      throw reason;
    }
  });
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
    if (result) { setSubmittedReceipt(result.requestId); setDeletionUnknown(false); setConfirm(false); setPassword(''); }
  };
  return (
    <AppLayout role={role} narrow>
      <PageHeader title="Управление данными" titleRef={titleRef} back={{ onClick: onBack, label: 'Назад к настройкам' }} />
      <div className="trk-form">
        <PasswordField label="Текущий пароль" autoComplete="current-password" noStrength value={password}
          error={passwordTooLong(password) ? passwordLengthMessage : undefined}
          onChange={(e) => {setPassword(e.target.value);download.reset();deletion.reset();}} />
        {api.mode === 'mock' && <p className="sm muted">Демо: обращения остаются в этом браузере.</p>}
      </div>
      <Card as="section" pad="sm">
        <div className="trk-form">
          <h2 className="trk-cardtitle">Копия данных</h2>
          <p>Это не полная выгрузка: только основные данные аккаунта. Без переписки, истории уроков, документов и чужих данных.</p>
          <details>
            <DisclosureSummary>Что входит в файл</DisclosureSummary>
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
            <DisclosureSummary>Что будет после запроса</DisclosureSummary>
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
            {deletionUnknown?<div className="trk-form"><output>Не удалось подтвердить, зарегистрирован ли запрос.</output><Button variant="line" loading={deletionCheck.pending} onClick={async()=>{
              const actual=await deletionCheck.run();if(actual!==undefined){receiptQuery.setData(actual);if(actual){setSubmittedReceipt(actual.requestId);setPassword('')}setDeletionUnknown(false);deletion.reset();}
            }}>Проверить запрос</Button><FormError error={deletionCheck.error}/></div>:<Button variant="line" disabled={!canSend || receiptQuery.loading || !!receiptQuery.error} onClick={() => { deletion.reset(); setConfirm(true); }}>Запросить удаление аккаунта</Button>}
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
