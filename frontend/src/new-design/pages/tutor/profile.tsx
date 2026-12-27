import { ownerDocumentStatus } from '../../lib/document-status';
import { isLinkOnlyPlacement } from '../../lib/placement-visibility';
import { useLayoutEffect, useRef, useState } from 'react';
import { achievementIcon } from '../../ui/icon';
import { api, ApiError, studentPriceOf } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { TutorStatus } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { minutes, rub } from '../../lib/format';
import { Button, Card, ConfirmDialog, FormError, Icon, Note, PageHeader, QueryView, Rows, Section, Status, Tags } from '../../ui';
import './profile.css';

const STATUS: Record<TutorStatus, { tone: 'ok' | 'wait' | 'neutral' | 'bad'; text: string }> = {
  draft: { tone: 'neutral', text: 'Черновик' },
  review: { tone: 'wait', text: 'На проверке' },
  published: { tone: 'ok', text: 'Опубликована' },
  hidden: { tone: 'neutral', text: 'Скрыта' },
};
function ProfilePortrait({ photo, name }: { photo?: string | null; name: string }) {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <div className="trk-preview-photo p-owner-portrait">
      {photo && !unavailable ? <img src={photo} alt={`Фото: ${name}`} onError={() => setUnavailable(true)} /> : (
        <div className="trk-photo-empty p-owner-portrait-empty">
          <Icon name="user" />
          <span className="trk-sr">{unavailable ? 'Фото не загрузилось' : 'Фото не добавлено'}</span>
        </div>
      )}
    </div>
  );
}

/** Моя анкета: статус и вся основная информация в ячейках-таблице, ниже документы. */
export default function TutorProfilePage() {
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const placement = useQuery('placement', () => api.getPlacement());
  const [confirmPause, setConfirmPause] = useState(false);
  const placementLabel = useRef<HTMLOutputElement>(null);
  const placementCheck = useRef<HTMLDivElement>(null);
  const retryFocus = useRef(false);
  useLayoutEffect(() => {
    if (!retryFocus.current || placement.loading) return;
    retryFocus.current = false;
    if (document.activeElement !== document.body && !placementCheck.current?.contains(document.activeElement)) return;
    const next = placement.error ? placementCheck.current?.querySelector('button') : placementLabel.current;
    next?.focus({ preventScroll: true });
  }, [placement.loading, placement.error]);
  const visibility = useMutation(async (paused: boolean) => {
    try{return await api.setTutorPaused(paused);}
    catch(error){
      if(!(error instanceof ApiError)||error.status===0||error.status===408||error.status>=500||error.status===409){
        setConfirmPause(false);profile.reload();placement.reload();
        throw new ApiError('Не удалось подтвердить изменение. Проверьте текущую видимость анкеты.',0);
      }
      throw error;
    }
  });
  const setPaused = async (paused: boolean) => {
    const changed = await visibility.run(paused);
    if (!changed) return;
    if (profile.data) profile.setData({ ...profile.data, ownerPaused: changed.paused });
    if (placement.data) placement.setData({ ...placement.data, visible: changed.visible });
    placement.reload();
    setConfirmPause(false);
  };
  const documents = useQuery('my-documents', () => api.listDocuments());
  return (
    <AppLayout role="tutor">
      <PageHeader title="Моя анкета" />
      <QueryView query={{...profile,data:profile.error?undefined:profile.data}}>
        {(p) => {
          const isPublished = p.status === 'published';
          const canCheckVisibility = isPublished && !p.ownerPaused;
          const linkOnly = isLinkOnlyPlacement(placement.data);
          const canOpenPublic = canCheckVisibility && !placement.loading && !placement.error && placement.data?.published && (placement.data.visible || linkOnly);
          const listing = !isPublished ? 'Не видна ученикам' : p.ownerPaused ? 'Показ приостановлен'
            : placement.error ? 'Не удалось проверить видимость'
              : placement.loading || !placement.data ? 'Проверяем видимость…'
              : linkOnly ? 'Доступна по ссылке'
              : placement.data.visible ? 'Видна ученикам' : 'Не видна ученикам';
          return <>
            <div className="p-owner-workspace">
            <Card className="p-owner-visibility" as="section">
              <h2 className="trk-cardtitle">Показ анкеты</h2>
              <div className="trk-profile-status" ref={placementCheck}>
                <Status tone={STATUS[p.status].tone}>{STATUS[p.status].text}</Status>
                <output className="muted sm" tabIndex={-1} ref={placementLabel}>{listing}</output>
                {canCheckVisibility && placement.error && <Button variant="line" size="s" onClick={() => {
                  retryFocus.current = true;
                  placement.reload();
                }}>Проверить ещё раз</Button>}
              </div>
              <Button to="/tutor/profile/edit" state={{ from: "/tutor/profile" }} className="p-owner-edit">Редактировать анкету</Button>
              {isPublished && <div className="trk-profile-actions p-owner-actions">
                {canOpenPublic && <Button to={`/teachers/${p.slug}/`} state={{ back: "/tutor/profile" }} aria-label="Открыть как ученик" variant="line">Как ученик</Button>}
                <Button to="/tutor/profile/stats" aria-label="Результаты размещения" variant="line">Статистика</Button>
                <Button to="/tutor/finance" variant="line">Размещение</Button>
                <Button variant="line" loading={visibility.pending} disabled={profile.loading || placement.loading || !!placement.error}
                  aria-label={p.ownerPaused ? 'Возобновить показ' : 'Скрыть анкету'}
                  onClick={() => { visibility.reset(); if (p.ownerPaused) void setPaused(false); else setConfirmPause(true); }}>
                  {p.ownerPaused ? 'Возобновить' : 'Скрыть анкету'}
                </Button>
              </div>}
              {!confirmPause && <FormError error={visibility.error} />}
            </Card>
            {p.status === 'hidden' && p.moderationNote && <Note tone="bad" icon="alert" action={<Button size="s" to="/tutor/profile/edit">Исправить</Button>}>Анкета скрыта администратором: {p.moderationNote}</Note>}
            {isPublished && p.editingVersionState && <section className="p-owner-version" aria-label="Статус изменений">
              <Status tone={p.editingVersionState === 'pending' ? 'wait' : 'bad'}>{p.editingVersionState === 'pending' ? 'Изменения на проверке' : 'Изменения не одобрены'}</Status>
              <p className="muted sm">Публичная версия пока не изменилась.</p>
              {p.editingVersionState === 'rejected' && p.moderationNote?.trim() && <p className="p-owner-version-note">{p.moderationNote}</p>}
            </section>}
            {p.status === 'review' && <Note tone="info" icon="clock">Мы проверяем анкету, обычно это занимает до одного рабочего дня. Когда она будет опубликована, придёт уведомление.</Note>}
            {p.status === 'draft' && !p.moderationNote && <Note tone="info" icon="edit">Анкета ещё не опубликована. Заполните её, и ученики смогут записываться.</Note>}
            <Card as="article" className="trk-preview p-owner-preview">
              <header className="p-owner-summary">
                <ProfilePortrait key={p.photo ?? ''} photo={p.photo} name={p.name} />
                <div className="trk-preview-head">
                  <h2>{p.name || 'Без имени'}</h2>
                  <p className="muted">{p.headline || 'Короткое описание не заполнено'}</p>
                  {p.introMinutes > 0 && <Status tone="neutral" icon="gift">Бесплатное знакомство</Status>}
                </div>
              </header>
              {p.subjects.length > 0 && <section><h3>Предметы</h3><Tags items={p.subjects} /></section>}
              <section>
                <h3>Цены</h3>
                <Rows rows={[...(p.introMinutes ? [['Знакомство', `${minutes(p.introMinutes)}, бесплатно`] as [string, string]] : []), ...(p.durations.length?p.durations:[60]).map(duration=>['Занятие, '+minutes(duration),p.price?rub(Math.round(studentPriceOf(p.price)*duration/60)):'Не указана'] as [string,string])]} />
              </section>
              {p.about.trim() && <section><h3>О себе</h3><p>{p.about}</p></section>}
              {p.education.some((e) => e.title.trim() || e.text.trim()) && (
                <section><h3>Образование и достижения</h3>
                  <ul className="ach">
                    {p.education.filter((e) => e.title.trim() || e.text.trim()).map((e, i) => (
                      <li key={i}><span className="ic-sq"><Icon name={achievementIcon(e.title)} /></span><div>{e.title.trim() && <b>{e.title}</b>}{e.text.trim() && <span className="d">{e.text}</span>}</div></li>
                    ))}
                  </ul>
                </section>
              )}
              {p.experience && <section><h3>Опыт</h3><Tags items={[p.experience]} /></section>}
              {p.approach.trim() && <section><h3>Как проходят занятия</h3><p>{p.approach}</p></section>}
            </Card>
            <ConfirmDialog open={confirmPause} onClose={() => setConfirmPause(false)} onConfirm={() => { void setPaused(true); }}
              title="Скрыть анкету?" text="Новые ученики не увидят анкету. Существующие чаты и уроки сохранятся."
              confirmLabel="Скрыть анкету" pending={visibility.pending} error={visibility.error} />
            <Section title="Документы" className="p-owner-documents">
              <Button to="/tutor/documents" variant="line" state={{ from: "/tutor/profile" }}>{documents.data?.length === 0 ? 'Добавить документ' : 'Все документы'}</Button>
              <QueryView query={{...documents,data:documents.error?undefined:documents.data}} loading={<span className="muted">Загружаем…</span>} empty={(items) => (items.length ? null : <p className="muted">Документов пока нет. Добавьте диплом или сертификат в разделе документов.</p>)}>
                {(items) => <ul className="p-owner-doclist">
                  {items.map((d) => <li key={d.id}><span>{d.title}</span><Status tone={ownerDocumentStatus(d).tone}>{ownerDocumentStatus(d).text}</Status></li>)}
                </ul>}
              </QueryView>
            </Section>
            </div>
          </>;
        }}
      </QueryView>
    </AppLayout>
  );
}
