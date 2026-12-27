import {useListingProfile} from '../../lib/listing-observation';
import {choseProfile} from '../../lib/journey';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, LESSON_MINUTES, staticTutors, type Tutor } from '../../api';
import { confirmedProfileView, trackGoal, trackProfileViewOnce } from '../../../features/analytics';
import { TutorMetadata } from '../../seo/tutor-metadata';
import type { TutorBookingState, TutorProfileOrigin } from '../../lib/catalog-return';
import { guestProfileContactState } from '../../lib/guest-contact-return';
import { useQuery } from '../../api/hooks';
import { FavoriteButton } from '../../ui/favorite-button';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { lessonWhenLabel, minutes, plural, rub, lessonFee } from '../../lib/format';
import { MaterialsSection, ReviewsSection } from './profile-extras';
import { BackLink, Button, ErrorState, Icon, IconButton, LoadingList, Modal, Note, PageHeader, Section, SelectField, SlotPicker, Status, Tags, TextField } from '../../ui';
import { NotFoundBody } from './notfound';
import './profile.css';
import { achievementIcon } from '../../ui/icon';


// Put the long introduction below contact in a single-column phone layout.
const phoneLayout = '(max-width: 760px)';
function subscribeLayout(notify: () => void) {
  const media = window.matchMedia(phoneLayout);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}
const readPhoneLayout = () => window.matchMedia(phoneLayout).matches;
const serverLayout = () => false;

function notificationOrigin(state: unknown): string | undefined {
  const from = (state as { from?: string } | null)?.from;
  return typeof from === 'string' && /^\/(?:me|tutor)\/notifications\/?$/u.test(from) ? from : undefined;
}

/** Анкета репетитора: написать можно сразу, не выбирая слот или формат урока. */
export default function ProfilePage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { back, afterBooking = false, afterContact = false } = (location.state as TutorProfileOrigin | null) ?? {};
  const backToMyTutors = back === '/me/tutors' ? () => {
    if (!afterBooking && !afterContact && location.key !== 'default' && window.history.state?.idx > 0) void navigate(-1);
    else void navigate('/me/tutors', { state: { myTutorId: id } });
  } : undefined;
  const origin = (location.state as TutorProfileOrigin | null) ?? {};
  // A vanished or forbidden profile has the same useful destination as a
  // successful profile. Keep the existing catalogue search and bookmark.
  const notifications = notificationOrigin(location.state);
  const profileBack = notifications ? { label: 'К уведомлениям', to: notifications } : backToMyTutors ? { label: 'К моим репетиторам', onClick: backToMyTutors } :
    back === '/me/favorites' ? { label: 'К избранному', to: back } :
    back === '/#sky-tutors' || back === '/for-repetitor/#tutor-examples' ? {label:'К подборке',to:back} :
    back === '/ready' ? { label: 'К готовым помочь сейчас', to: '/ready', state: { catalogBack: origin.readyCatalogBack } } :
    back && /^\/teachers\/?(?:\?|$)/u.test(back) ? { label: back.includes('?') ? 'К результатам поиска' : 'К репетиторам', to: back, state: origin.catalogAnchor ? { catalogAnchor: origin.catalogAnchor } : undefined } :
    back === '/tutor/profile' ? { label: 'К моей анкете', to: back } :
    back && /^\/(me|tutor)\/chats(?:\/[^/?#]+)?\/?$/u.test(back) ? { label: 'К сообщениям', to: back } :
    { label: 'К репетиторам', to: '/teachers' };
  const viewed = useRef<Tutor | null>(null);
  const initial = useMemo(() => staticTutors().find((t) => t.id === id), [id]);
  const tutorQuery = useQuery(`tutor-${id}`, () => api.getTutor(id), initial);
  useEffect(()=>{if(tutorQuery.data)void api.recordJourneyValue?.('profile_view');},[tutorQuery.data]);
  const tutor = tutorQuery.data;
  const confirmedPublicProfile = confirmedProfileView(tutor, tutorQuery);
  useListingProfile(confirmedPublicProfile?.id);
  useEffect(() => trackProfileViewOnce(confirmedPublicProfile, viewed), [confirmedPublicProfile]);
  if (tutorQuery.status === 403 || tutorQuery.status === 404 || (!tutor && !tutorQuery.loading && !tutorQuery.error)) {
    return <PublicLayout tight><TutorMetadata tutor={null} /><NotFoundBody title={tutorQuery.status === 403 ? 'Анкета недоступна' : 'Анкета не найдена'} recovery={profileBack} /></PublicLayout>;
  }
  if (tutorQuery.error) return <PublicLayout tight><PageHeader title="Анкета преподавателя" back={profileBack} /><ErrorState text="Не удалось загрузить анкету." onRetry={tutorQuery.reload} /></PublicLayout>;
  if (!tutor) return <PublicLayout tight><PageHeader title="Анкета преподавателя" back={profileBack} /><LoadingList rows={3} /></PublicLayout>;
  return <Profile key={id} tutor={tutor} profileLoading={tutorQuery.loading} backToMyTutors={backToMyTutors} />;
}

function Profile({ tutor, profileLoading, backToMyTutors }: { tutor: Tutor; profileLoading: boolean; backToMyTutors?: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const origin = (location.state as TutorProfileOrigin | null) ?? {};
  const returningSlot = Boolean(origin.afterBooking && origin.bookingStart !== undefined);

  const phone = useSyncExternalStore(subscribeLayout, readPhoneLayout, serverLayout);
  const [bioExpanded, setBioExpanded] = useState(false);
  const bio = tutor.intro.trim() || tutor.headline.trim();
  const bioCharacters = Array.from(bio);
  const longBio = bioCharacters.length > 420;
  const bioPreview = bioCharacters.slice(0, 230).join('').replace(/\s+\S*$/u, '').trimEnd() || bioCharacters.slice(0, 230).join('');
  const [expanded, setExpanded] = useState(returningSlot);
  const schedulePanel = useRef<HTMLElement>(null);
  const revealSchedule = useRef(false);

  const reviews = useRef<HTMLElement>(null);
  // At 400% reflow, native scrolling can leave Shift+Tab on the rating
  // or the sticky portrait controls far above the viewport. Repair only
  // a keyboard-focused control which is actually occluded.
  function revealProfileFocus(target: HTMLElement) {
    if (!phone || !target.matches(':focus-visible') || !target.matches('.trh-pf-review-jump, .trh-pf-photo button')) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== target) return;
      const rect = target.getBoundingClientRect();
      if (target.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) return;
      if (target.closest('.trh-pf-photo')) window.scrollTo({ top: 0, behavior: 'instant' });
      else target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    });
  }

  function showSection(section: HTMLElement | null) {
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  const { user } = useSession();
  const preferred=Number(new URLSearchParams(location.search).get('durationMin'));
  const lessonMinutes = preferred&&tutor.durations?.includes(preferred)?preferred:(tutor.durations?.includes(LESSON_MINUTES) ? LESSON_MINUTES : tutor.durations?.[0] ?? LESSON_MINUTES);
  const lessonPrice = Math.round(tutor.studentPrice * lessonMinutes / 60);
  const [start, setStart] = useState<string | null>(returningSlot && origin.bookingStart && Number.isFinite(Date.parse(origin.bookingStart)) ? origin.bookingStart : null);
  const bookingActions = useRef<HTMLDivElement>(null);
  const revealBooking = useRef(false);
  const requestedSubject = new URLSearchParams(location.search).get('subject');
  const [editedSubject, setSubject] = useState<string | null>(null);
  const subject = [editedSubject, requestedSubject].find((item) => item && tutor.subjects.includes(item)) ?? tutor.subjects[0] ?? '';
  const from = useMemo(() => new Date().toISOString(), []);
  const slots = useQuery(tutor.canContact === false ? null : `profile-slots-${tutor.id}-${lessonMinutes}`, () => api.getTutorSlots(tutor.id, from, 14, lessonMinutes));
  useLayoutEffect(() => {
    if (!expanded) return;
    const short = matchMedia('(max-height: 540px)').matches;
    if (!short && !revealSchedule.current) return;
    const panel = schedulePanel.current;
    const slot = panel?.querySelector<HTMLElement>('button.slot:not(:disabled)');
    if (!panel || !slot) return;
    if (revealSchedule.current) panel.focus({ preventScroll: true });
    revealSchedule.current = false;
    // The picture can fill the phone's first screen. Opening the calendar
    // must reveal an actionable date/time, not just change the toggle label.
    // Avoid an unsolicited jump when the first time is already exposed.
    const rect = slot.getBoundingClientRect();
    if (!short && (!phone || (rect.top >= 0 && rect.bottom <= window.innerHeight))) return;
    const target = panel.getBoundingClientRect().height <= window.innerHeight * 0.7 ? panel : slot;
    target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  }, [expanded, phone, slots.loading]);
  const selectedStart = start && Date.parse(start)>Date.now() ? slots.data?.find(slot=>slot.available && Date.parse(slot.start)===Date.parse(start))?.start ?? null : null;
  useLayoutEffect(() => {
    if (!selectedStart || !revealBooking.current) return;
    revealBooking.current = false;
    if (matchMedia('(min-width: 1081px) and (max-height: 720px)').matches) {
      // Only after an explicit slot choice. Keep keyboard focus on the slot
      // and use the minimum native scroll instead of jumping to the page end.
      bookingActions.current?.querySelector('a')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }, [selectedStart]);
  const isTutorAccount = user?.role === 'tutor' || user?.role === 'admin';
  const { back: returnPath, catalogAnchor, readyCatalogBack, afterBooking = false, afterContact = false } = origin;
  const bookingState: TutorBookingState | undefined = returnPath ? { profileOrigin: { back: returnPath, catalogAnchor, readyCatalogBack } } : undefined;
  const returnState = returnPath === '/ready' ? { catalogBack: readyCatalogBack } : catalogAnchor ? { catalogAnchor } : undefined;
  const notifications = notificationOrigin(location.state);
  const backLabel = returnPath === '/#sky-tutors' || returnPath === '/for-repetitor/#tutor-examples' ? 'К подборке' : notifications ? 'К уведомлениям' : returnPath === '/me/favorites' ? 'К избранному' : returnPath === '/ready' ? 'К готовым помочь сейчас' : returnPath === '/tutor/profile' ? 'К моей анкете'
    : returnPath && /^\/(me|tutor)\/chats/.test(returnPath) ? 'К сообщениям' : 'Все преподаватели';
  const close = () => {
    if (backToMyTutors) return backToMyTutors();
    // A linked return from booking or a guest message creates a new profile entry;
    // another history Back would reopen the form instead of the catalogue.
    if (!afterBooking && !afterContact && location.key !== 'default' && window.history.state?.idx > 0) void navigate(-1);
    else void navigate(notifications ?? returnPath ?? '/teachers', { state: returnState });
  };
  const [shareFallback, setShareFallback] = useState('');
  const [copied, setCopied] = useState(false);
  const [portraitFailure, setPortraitFailure] = useState<{ key: string; stage: 'original' | 'placeholder' }>();
  const portraitKey = JSON.stringify([tutor.photo, tutor.photoSrcSet]);
  const portraitStage = portraitFailure?.key === portraitKey ? portraitFailure.stage : 'responsive';
  const portraitSet = portraitStage === 'responsive' ? tutor.photoSrcSet : undefined;
  const portraitImage = useRef<HTMLImageElement>(null);
  const nextPortraitStage = portraitSet ? 'original' : 'placeholder';
  const handlePortraitError = useCallback(() => {
    setPortraitFailure((previous) =>
      previous?.key === portraitKey && (previous.stage === nextPortraitStage || previous.stage === 'placeholder')
        ? previous
        : { key: portraitKey, stage: nextPortraitStage });
  }, [portraitKey, nextPortraitStage]);
  useEffect(() => {
    const image = portraitImage.current;
    // A prerendered portrait can fail before React attaches the error handler.
    if (image?.complete && image.naturalWidth === 0) handlePortraitError();
  }, [handlePortraitError]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 3500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    const shareUrl = new URL(window.location.pathname, window.location.origin);
    if (tutor.subjects.length > 1 && subject) shareUrl.searchParams.set('subject', subject);
    if (preferred === lessonMinutes && tutor.durations?.includes(lessonMinutes)) shareUrl.searchParams.set('durationMin', String(lessonMinutes));
    const url = shareUrl.href;
    setCopied(false);
    if (navigator.share) {
      try { await navigator.share({ title: tutor.name, url }); return; }
      catch (error) { if (error instanceof Error && error.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch { setShareFallback(url); }
  };

  const bookHref = `/book/${tutor.id}?kind=regular&subject=${encodeURIComponent(subject)}${preferred===lessonMinutes ? '&durationMin='+lessonMinutes : ''}${selectedStart ? `&start=${encodeURIComponent(selectedStart)}` : ''}`;
  // выбранное время переносится и в знакомство: оно короче урока, поэтому то же начало обычно свободно
  const introHref = `/book/${tutor.id}?kind=intro&subject=${encodeURIComponent(subject)}&durationMin=${lessonMinutes}${selectedStart ? `&start=${encodeURIComponent(selectedStart)}` : ''}`;
  const write = () => {
    choseProfile(tutor.id);
    navigate(`/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`, { state: !user ? guestProfileContactState(tutor.id, location.search, origin) : undefined });
  };


  const rating = tutor.reviewsCount > 0 && tutor.rating != null
    ? tutor.rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : null;
  const reviewsLabel = `${tutor.reviewsCount.toLocaleString('ru-RU')} ${plural(tutor.reviewsCount, 'отзыв', 'отзыва', 'отзывов')}`;
  const listedSubjects = Array.from(new Set(tutor.subjects.length ? tutor.subjects : tutor.cardSubjects.split(' / ').filter(Boolean)));
  const achievements = tutor.achievements.filter((item) => item.title.trim() || item.text.trim());
  const helpTopics = tutor.helpTopics.filter((topic) => topic.trim());
  const durations = Array.from(new Set(tutor.durations ?? [])).filter(value => Number.isInteger(value) && value > 0);
  const canChooseDuration = !isTutorAccount && tutor.canContact !== false && durations.length > 1;
  const hasShorterDuration = canChooseDuration && durations.some(value => value < lessonMinutes);
  const chooseDuration = (next: number) => {
    if (!durations.includes(next) || next === lessonMinutes) return;
    const search = new URLSearchParams(location.search);
    search.set('durationMin', String(next));
    setStart(null);
    setExpanded(true);
    navigate({pathname:location.pathname,search:search.toString()},{replace:true,state:location.state,preventScrollReset:true});
  };
  const hasSlots = tutor.canContact !== false && slots.data?.some(slot => slot.available);
  // An empty successful result is different from an unavailable schedule or a
  // request still in flight. Keep contact independent of all three states.
  const noSlots = tutor.canContact !== false && !slots.loading && !slots.error && slots.data !== undefined && !hasSlots;
  // A short introductory meeting can still fit even when a regular lesson cannot.
  // Only check its calendar after a successful empty regular result; never treat
  // a pending/failed secondary query as evidence that both calendars are empty.
  const checkShortIntro = noSlots && !isTutorAccount && Boolean(subject) && tutor.introMinutes > 0 && tutor.introMinutes < lessonMinutes;
  const introSlots = useQuery(checkShortIntro ? `profile-intro-slots-${tutor.id}-${tutor.introMinutes}` : null,
    () => api.getTutorSlots(tutor.id, from, 14, tutor.introMinutes, {kind:'intro'}));
  const hasShortIntro = checkShortIntro && !introSlots.error && introSlots.data?.some(slot => slot.available);
  const knownEmpty = !checkShortIntro || (!introSlots.loading && !introSlots.error && introSlots.data !== undefined && !hasShortIntro);
  const introduction = bio && (longBio ? <div className="trh-pf-bio">
                <p className="trh-pf-intro" id="profile-intro">{bioExpanded ? bio : bioPreview + '…'}</p>
                <Button variant="line" size="s" aria-controls="profile-intro" aria-expanded={bioExpanded} onClick={() => setBioExpanded(value => !value)}>{bioExpanded ? 'Свернуть' : 'Читать полностью'}</Button>
              </div> : <p className="trh-pf-intro" data-long={bio.length > 180 || undefined}>{bio}</p>);
  const booking = (
    <div className="trh-sec trh-pf-booking">
      {tutor.subjects.length > 1
        ? <SelectField label="Предмет" value={subject} onChange={(event) => setSubject(event.target.value)} options={tutor.subjects} />
        : <div className="g4 trh-pf-fixed-subject"><span className="sm muted">Предмет</span><b>{subject}</b></div>}
      <div className="trh-pf-lesson-rate"><b className="tn trk-price-xl">{lessonFee(lessonPrice)}</b> <span>за {minutes(lessonMinutes)}</span></div>
      {selectedStart && <output className="trh-pf-chosen"><Icon name="clock" size={16} />Выбрано: {lessonWhenLabel(selectedStart)}</output>}
      {isTutorAccount ? <Note tone="plain">Записываться могут ученики. Войдите в аккаунт ученика.</Note> : (
        <div className="trh-pf-actions" ref={bookingActions}>
          <Button variant="line" to={bookHref} state={bookingState} size="lg" block disabled={!subject} onClick={() => trackGoal('book_start', { kind: 'regular' })}>Записаться на урок</Button>
          {tutor.introMinutes > 0 && subject && <Button to={introHref} state={bookingState} variant="line" className="trh-pf-intro-action" block onClick={() => trackGoal('book_start', { kind: 'intro' })}>Бесплатное знакомство</Button>}
        </div>
      )}
    </div>
  );

  return (
    <PublicLayout tight bareMobile>
      <TutorMetadata tutor={tutor} />
      {copied && <output className="trh-pf-copied">Ссылка скопирована</output>}
      <Modal open={!!shareFallback} onClose={() => setShareFallback('')} title="Поделиться анкетой">
        <TextField label="Скопируйте ссылку" value={shareFallback} readOnly onFocus={(event) => event.target.select()} />
      </Modal>
      <div className="trh-pf-backwrap">
        {returnPath === '/me/tutors'
          ? <IconButton icon="back" label="К моим репетиторам" onClick={close} className="trk-back" />
          : <BackLink to={notifications ?? returnPath ?? '/teachers'} state={returnState}>{backLabel}</BackLink>}
        <IconButton icon="share" label="Поделиться" onClick={share} className="trh-pf-share-top" />
      </div>
      <div className="trh-pf profile-contact-first" onFocusCapture={event => revealProfileFocus(event.target)}>
        <div className="trh-pf-main" data-review-layout-pending={profileLoading || slots.loading || introSlots.loading ? '' : undefined}>
          <section className="trh-pf-top" aria-labelledby="tutor-name">
            <div className="trh-pf-portrait-stage">
              <div className="trh-pf-photo">
                {tutor.photo && portraitStage !== 'placeholder' ? (
                  <img key={portraitKey + portraitStage} ref={portraitImage} src={tutor.photo} srcSet={portraitSet}
                    sizes="(min-width: 761px) 160px, 100vw" alt={`Фото: ${tutor.name}`} fetchPriority="high" decoding="async"
                    onError={handlePortraitError} />
                ) : <Icon name="user" size={40} />}
                <IconButton icon="back" label={notifications ? 'К уведомлениям' : 'Назад'} onClick={close} className="trh-pf-back" />
                <IconButton icon="share" label="Поделиться" onClick={share} className="trh-pf-share" />
              </div>
            </div>
            <div className="trh-pf-sheet">
              <div className="trh-sec">
                <div className="trk-profile-name-row" data-long-name={tutor.name.length > 26 || undefined}>
                  <h1 className="trh-h1" id="tutor-name">{tutor.name}</h1>
                  <FavoriteButton tutor={tutor} returnTo={location.pathname + location.search} />
                  {rating && <button type="button" className="trh-pf-review-jump" aria-label={`Отзывы: ${rating} из 5, ${reviewsLabel}`} aria-controls="profile-reviews" onClick={() => showSection(reviews.current)}>
                    <span>{rating} из 5</span>
                    <span className="trh-pf-review-count">{reviewsLabel}</span>
                  </button>}
                </div>
                {listedSubjects.length > 0 && <p className="trh-pf-subjects">{listedSubjects.join(' · ')}</p>}
                {tutor.lessonFormat && <span className="muted sm">{{online: 'Онлайн', in_person: 'Очно', both: 'Онлайн или очно'}[tutor.lessonFormat]}</span>}
                {(tutor.documentsVerified || tutor.introMinutes > 0) && <div className="fr fw u-gap8">
                  {tutor.documentsVerified && <Status tone="ok" icon="shield">Документы проверены</Status>}
                  {tutor.introMinutes > 0 && <span className="trh-pf-intro-tag"><Icon name="gift" />Бесплатное знакомство</span>}
                </div>}
              </div>
              {!phone && introduction}
            </div>
          </section>

            <aside className="trh-pf-scheduling" aria-label="Связь с преподавателем">
              <p className="profile-fee"><b>{lessonFee(lessonPrice)}</b> <span>за {minutes(lessonMinutes)}</span></p>
              {tutor.canContact === false && !isTutorAccount && <Note tone="plain">Анкета доступна по ссылке. Написать могут получатели отклика и прежние собеседники.</Note>}
              {canChooseDuration && (expanded || (noSlots && hasShorterDuration)) && <SelectField label="Длительность занятия"
                value={String(lessonMinutes)} onChange={event => chooseDuration(Number(event.target.value))}
                options={durations.map(value => ({value:String(value),label:minutes(value)}))}/>}
              {noSlots && <output className="sm muted trh-pf-availability">
                {knownEmpty && !hasShorterDuration ? <>Нет свободного времени на ближайшие 14 дней.{!isTutorAccount && ' Напишите преподавателю, чтобы договориться.'}</> : <>На урок длительностью {minutes(lessonMinutes)} нет времени в ближайшие 14 дней.{hasShorterDuration && ' Попробуйте меньшую длительность.'}</>}
              </output>}
              {tutor.canContact !== false && !isTutorAccount && <Button className="trk-contact-action" onClick={write} size="lg" block>Написать</Button>}
              {hasShortIntro && <Button variant="line" block to={introHref} state={bookingState} onClick={() => trackGoal('book_start', { kind: 'intro' })}>Бесплатное знакомство</Button>}
              {checkShortIntro && introSlots.error && <ErrorState text="Не удалось загрузить время для знакомства." onRetry={introSlots.reload}/>}
              {tutor.canContact !== false && slots.loading && !slots.data && <output className="sm muted">Проверяем свободное время…</output>}
              {slots.error && <ErrorState text={slots.error} onRetry={slots.reload} />}
              {hasSlots && <Button variant="line" block aria-expanded={expanded} aria-controls="schedule"
                onClick={() => { revealSchedule.current = !expanded; setExpanded(!expanded); }}>{expanded ? 'Скрыть расписание' : 'Расписание'}</Button>}
              {hasSlots && expanded && <>
              <section ref={schedulePanel} className="trh-pf-calendar" id="schedule" aria-label="Расписание занятий" tabIndex={-1}>
                <Section title="Свободное время">
                  <SlotPicker days={14} slots={slots.data ?? []} loading={slots.loading && !slots.data} value={selectedStart} onChange={(next) => { revealBooking.current = true; setStart(next); }} onDayChange={() => setStart(null)} timezoneInToolbar showTimezone={false} />
                </Section>
              </section>
              {booking}
              </>}
            </aside>
          <div className="trh-pf-details">
            {phone && introduction}

            {achievements.length > 0 && <>
              <hr className="rule" />
              <Section title="Образование и достижения">
                <ul className="ach">
                  {achievements.map((item) => (
                    <li key={item.title}>
                      <span className="trh-pf-ach-icon"><Icon name={achievementIcon(item.title) === 'star' ? (/разработчик|python|программ|код/i.test(item.title) ? 'book' : 'check') : achievementIcon(item.title)} /></span>
                      <div>{item.title.trim() && <b>{item.title}</b>}{item.text.trim() && <span className="d">{item.text}</span>}</div>
                    </li>
                  ))}
                </ul>
              </Section>
            </>}

            {tutor.experience?.trim() && <>
              <hr className="rule" />
              <Section title="Опыт"><div><Tags items={[tutor.experience]} /></div></Section>
            </>}

            {helpTopics.length > 0 && <>
              <hr className="rule" />
              <Section title="С чем поможет"><div><Tags items={helpTopics} /></div></Section>
            </>}

            {tutor.approach?.trim() && <>
              <hr className="rule" />
              <Section title="Как проходят занятия"><p className="cap trh-pf-text">{tutor.approach}</p></Section>
            </>}

            {(tutor.introMinutes > 0 || lessonMinutes !== 60) && <>
              <hr className="rule" />
              <Section title="Цены">
                <div>
                  {tutor.introMinutes > 0 && <div className="rowline"><span><b>Знакомство</b><br /><span className="muted">{minutes(tutor.introMinutes)}, один раз</span></span><b className="u-ok">бесплатно</b></div>}
                  <div className="rowline"><span><b>Занятие</b><br /><span className="muted">{minutes(lessonMinutes)}</span></span><b className="tn">{lessonFee(lessonPrice)}</b></div>
                  <p className="sm muted">Оплата напрямую репетитору, без комиссии за урок.</p>
                  {lessonMinutes !== 60 && tutor.studentPrice > 0 && <p className="sm muted">Для сравнения в каталоге: {rub(tutor.studentPrice)} за 60 минут.</p>}
                </div>
              </Section>
            </>}

            {/* Загрузка отзывов и материалов не сдвигает календарь после перехода. */}
            <MaterialsSection tutorId={tutor.id} />
            <ReviewsSection tutor={tutor} sectionRef={reviews} />
          </div>
        </div>
      </div>

    </PublicLayout>
  );
}
