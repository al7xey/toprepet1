import { lessonTiming } from '../lib/lesson-timing';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LESSON_MINUTES, TUTOR_HEADLINE_MAX_LENGTH } from '../api';
import type { Lesson, Role, Slot, Tutor } from '../api/types';
import { bookingDayKey, bookingDayLabel, bookingDayParts, bookingTimeLabel, minutes, plural, rub, lessonFee, timeLabel, lessonWhenLabel, archivedLessonWhenLabel } from '../lib/format';
import { useNow } from '../lib/useNow';
import { useSession } from '../api/session';
import { FavoriteButton } from './favorite-button';
import { Icon } from './icon';
import { onChoiceTabKey, Person, Status, useRovingTabFocus, type Tone } from './kit';
import type { CatalogAnchor } from '../lib/catalog-return';
import { useChoiceLens } from './choice-lens';
import { useTutorPortrait } from './tutor-portrait';

/* ---------- Репетиторы ---------- */

function tutorCardDescription(tutor: Tutor) {
  const headline = tutor.headline?.trim() || '';
  // У типовых анкет предмет уже вынесен в заголовок. Произвольный текст не режем по двоеточию.
  const specialty = headline.replace(/^Репетитор (?:по [^:]+|начальных классов):\s*/iu, '');
  const text = (specialty || tutor.intro?.trim() || headline).replace(/\s+/gu, ' ');
  const characters = Array.from(text);
  if (characters.length <= TUTOR_HEADLINE_MAX_LENGTH) return text;

  const preview = characters.slice(0, TUTOR_HEADLINE_MAX_LENGTH - 1).join('');
  const wordBoundary = preview.lastIndexOf(' ');
  return `${wordBoundary > preview.length * 0.7 ? preview.slice(0, wordBoundary) : preview.trimEnd()}…`;
}

const SUBJECT_NAMES = ['Математика', 'Русский язык', 'Английский язык', 'Информатика', 'Физика', 'Химия', 'Биология', 'История', 'Обществознание', 'География', 'Литература'];
/** Предмет в том же написании, что в фильтрах: «Английский» → «Английский язык». */
const canonicalSubject = (name: string) => SUBJECT_NAMES.find((full) => full.toLowerCase() === name.toLowerCase()) ?? SUBJECT_NAMES.find((full) => full.toLowerCase().startsWith(`${name.toLowerCase()} `)) ?? name;

/** Карточка для сравнения репетиторов в каталоге и на витринах. */
export function TutorCard({ tutor, priority, compact = false, onOpen, profileLink }: { priority?: boolean; compact?: boolean; tutor: Tutor; onOpen?: (id: string) => CatalogAnchor | undefined; profileLink?: { to: string; state?: unknown } }) {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const { user } = useSession();
  const readyOrigin = /^\/ready\/?$/.test(pathname);
  const showcaseBack = pathname === '/' ? '/#sky-tutors' : /^\/for-repetitor\/?$/u.test(pathname) ? '/for-repetitor/#tutor-examples' : undefined;
  const back = /^\/teachers\/?$/.test(pathname) ? pathname + search : undefined;
  const filters = back ? new URLSearchParams(search).getAll('subject') : [];
  const matches = tutor.subjects.filter((name) =>
    filters.some((filter) => canonicalSubject(name).toLocaleLowerCase('ru-RU') === canonicalSubject(filter).toLocaleLowerCase('ru-RU')),
  );
  const requested=back?Number(new URLSearchParams(search).get('durationMin')):0;
  const selectedMinutes=tutor.durations?.includes(requested)?requested:undefined;
  const options=new URLSearchParams();
  if(matches.length===1)options.set('subject',matches[0]);
  if(selectedMinutes)options.set('durationMin',String(selectedMinutes));
  const subjectSearch=options.size?'?'+options:'';
  const href = `/teachers/${tutor.id}/${subjectSearch}`;
  const handleOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!back || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const catalogAnchor = onOpen?.(tutor.id);
    if (!catalogAnchor) return;
    event.preventDefault();
    void navigate(href, { state: { back, catalogAnchor } });
  };
  const rating = tutor.reviewsCount > 0 && tutor.rating != null
    ? tutor.rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : null;
  const subjects = tutor.subjects.filter((subject) => subject.trim()).map((subject) => subject.trim());
  const cardSubjects = [...new Set(subjects.length ? subjects : tutor.cardSubjects.split(' / ').filter(Boolean))];
  // Keep the searched subject visible even in a listing with many subjects.
  const matchedKeys = new Set(matches.map((name) => canonicalSubject(name).toLocaleLowerCase('ru-RU')));
  const sortedSubjects = [...new Set([...matches, ...cardSubjects].map(canonicalSubject))];
  const maxVisibleSubjects = 3;
  const visibleSubjects = sortedSubjects.slice(0, maxVisibleSubjects);
  const primarySubject = visibleSubjects[0];
  const secondarySubjects = visibleSubjects.slice(1);
  const extraSubjects = sortedSubjects.length - visibleSubjects.length;
  const formatLabel = tutor.lessonFormat === 'both' ? 'Онлайн и очно' : tutor.lessonFormat === 'in_person' ? 'Очно' : 'Онлайн';
  const description = tutorCardDescription(tutor);
  // Сравнение всегда за час. При другом стандартном уроке показываем и его реальную цену.
  const lessonLength = selectedMinutes ?? (tutor.durations?.includes(LESSON_MINUTES) ? LESSON_MINUTES : tutor.durations?.[0] ?? LESSON_MINUTES);
  const { imageRef, failed, activeSrcSet, style } = useTutorPortrait(tutor.photo, tutor.photoSrcSet);

  if (!compact) {
  const card = (
    <Link state={pathname === '/me/favorites' ? { back: pathname } : back ? { back } : readyOrigin ? { back: '/ready', readyCatalogBack: state?.catalogBack } : showcaseBack ? {back:showcaseBack} : undefined} onClick={handleOpen} data-tutor-id={tutor.id} className="tc s tutor-card tutor-card--sketch" to={href} draggable={false}>
      <span className="tutor-card-top">
        <span className="tutor-card-photo" aria-hidden="true">
          {tutor.photo && !failed ? <img ref={imageRef} src={tutor.photo} srcSet={activeSrcSet} sizes="(min-width: 961px) 72px, 60px" alt="" loading={priority ? 'eager' : 'lazy'} decoding="async" draggable={false} /> : <Icon name="user" size={30} />}
        </span>
        <span className="tutor-card-header-main">
          {primarySubject && (
            <span className="tutor-card-subject">
              <span className="tutor-card-subject-tag tutor-card-subject-primary" data-matched={matchedKeys.has(primarySubject.toLocaleLowerCase('ru-RU')) ? 'true' : undefined}>{primarySubject}</span>
              {secondarySubjects.map((subject) => (
                <span className="tutor-card-subject-tag tutor-card-subject-secondary" data-matched={matchedKeys.has(subject.toLocaleLowerCase('ru-RU')) ? 'true' : undefined} key={subject}>{subject}</span>
              ))}
              {extraSubjects > 0 && (
                <span className="tutor-card-subject-overflow" title={sortedSubjects.slice(maxVisibleSubjects).join(', ')}>
                  +{extraSubjects}<span className="trk-sr">: {sortedSubjects.slice(maxVisibleSubjects).join(', ')}</span>
                </span>
              )}
            </span>
          )}
          <span className="tutor-card-heading">
            <span className="tutor-card-title">
              <span className="trh-tutor-name" title={tutor.name}>{tutor.name}</span>
            </span>
          </span>
          <span className="tutor-card-meta">
            {tutor.reviewsCount > 0 ? (
              <span className="trh-card-reviews">
                {rating && <span className="rt" aria-label={`Оценка ${rating} из 5`}>{rating}<Icon name="star-on" size={14} /></span>}
                <span className="tutor-card-review-label">{tutor.reviewsCount.toLocaleString('ru-RU')} {plural(tutor.reviewsCount, 'отзыв', 'отзыва', 'отзывов')}</span>
              </span>
            ) : <span className="trh-card-reviews"><span className="tutor-card-review-label">Пока нет отзывов</span></span>}
          </span>
        </span>
      </span>

      <span className="tutor-card-body">
        {(tutor.intro?.trim() || description) && <span className="tutor-preview">{tutor.intro?.trim() || description}</span>}
      </span>

      <span className="tutor-card-footer">
        <span className="tutor-card-summary">
          {tutor.experience.trim() ? (
            <span className="tutor-card-experience">Опыт {tutor.experience.trim().toLocaleLowerCase('ru-RU')}</span>
          ) : (
            <span className="tutor-card-experience">{formatLabel}</span>
          )}
        </span>
        <span className="trh-price">
          <b>{lessonFee(Math.round(tutor.studentPrice * lessonLength / 60))}</b>
          <small>за {minutes(lessonLength)}</small>
          {lessonLength !== LESSON_MINUTES && tutor.studentPrice > 0 && <small className="tutor-card-hourly">· {rub(tutor.studentPrice)}/ч</small>}
        </span>
      </span>
    </Link>
  );

  if (!user || user.role === 'student') {
    return <div className="fav-card-wrap">
      {card}
      <FavoriteButton tutor={tutor} returnTo={href} />
    </div>;
  }
  return card;
  }

  // Компактная карточка (списки в кабинете): фото, имя, отзывы, предметы.
  return (
    <Link state={profileLink?.state ?? (back ? { back } : undefined)} onClick={handleOpen} data-tutor-id={tutor.id} className="tc s tutor-card tutor-card--compact" to={profileLink?.to ?? href} style={style} draggable={false}>
      <span className="tutor-card-photo" aria-hidden="true">
        {tutor.photo && !failed ? (
          <img ref={imageRef} src={tutor.photo} srcSet={activeSrcSet} sizes="(min-width: 761px) 200px, 88px" alt="" loading={priority ? 'eager' : 'lazy'} decoding="async" draggable={false} />
        ) : <Icon name="user" size={28} />}
      </span>
      <span className="tutor-card-main">
        {cardSubjects.length > 0 && <span className="tutor-card-subject">{cardSubjects.map((subject) => <span className="tutor-card-subject-tag" key={subject}>{canonicalSubject(subject)}</span>)}</span>}
        <span className="tutor-card-head">
          <span className="trh-tutor-name" title={tutor.name}>{tutor.name}</span>
          <span className="trh-card-reviews">
            {rating && <span className="rt" aria-label={`Оценка ${rating} из 5`}><Icon name="star-on" size={14} />{rating}</span>}
            {tutor.reviewsCount > 0 ? <span className="tutor-card-review-label">{tutor.reviewsCount.toLocaleString('ru-RU')} {plural(tutor.reviewsCount, 'отзыв', 'отзыва', 'отзывов')}</span> : <span className="tutor-card-review-label">Пока нет отзывов</span>}
          </span>
          {tutor.documentsVerified === true && <span className="tutor-card-verification"><Icon name="shield" size={15} />Документы проверены</span>}
        </span>
      </span>
    </Link>
  );
}

/** Каталог и прокручиваемая витрина используют одну карточку. */
export function TutorGrid({ tutors, layout = 'grid', children, onOpen }: { tutors: Tutor[]; layout?: 'grid' | 'row'; children?: ReactNode; onOpen?: (id: string) => CatalogAnchor | undefined }) {
  return (
    <div className={layout === 'row' ? 'tcg trh-teachers' : 'tcg trh-grid'}>
      {tutors.map((t, index) => <TutorCard key={t.id} tutor={t} onOpen={onOpen} priority={layout === 'row' || index < 8} />)}
      {children}
    </div>
  );
}

/** Анкета ученика для репетитора: фото слева, имя и подпись справа. Без фото — пустая заглушка. */
export function StudentCard({ name, photo, sub, children, small }: { name: string; photo?: string | null; sub?: ReactNode; children?: ReactNode; small?: boolean }) {
  return (
    <div className={small ? 'trk-student small' : 'trk-student'}>
      <div className="trk-student-photo">{photo ? <img src={photo} alt={`Фото: ${name}`} loading="lazy" decoding="async" /> : <Icon name="user" />}</div>
      <div className="trk-student-text"><b>{name}</b>{sub && <span>{sub}</span>}{children}</div>
    </div>
  );
}

/* ---------- Уроки ---------- */

const STATUS: Record<Lesson['status'], { tone: Tone; icon: string; student: string; tutor: string; headline: string }> = {
  pending: { headline: 'Ждём подтверждения', tone: 'wait', icon: 'clock', student: 'Ждёт подтверждения', tutor: 'Нужно подтвердить' },
  confirmed: { headline: 'Запись подтверждена', tone: 'ok', icon: 'circle-check', student: 'Подтверждён', tutor: 'Подтверждён' },
  declined: { headline: 'Репетитор отклонил запись', tone: 'neutral', icon: 'x', student: 'Отклонён', tutor: 'Вы отклонили' },
  expired: { headline: 'Запись не подтвердили вовремя', tone: 'neutral', icon: 'clock', student: 'Не подтверждён вовремя', tutor: 'Время на ответ вышло' },
  cancelled: { headline: 'Запись отменена', tone: 'neutral', icon: 'x', student: 'Отменён', tutor: 'Отменён' },
  completed: { headline: 'Занятие состоялось', tone: 'ok', icon: 'check', student: 'Состоялся', tutor: 'Состоялся' },
  no_show_student: { headline: 'Неявка ученика', tone: 'neutral', icon: 'alert', student: 'Неявка ученика', tutor: 'Ученик не пришёл' },
  no_show_tutor: { headline: 'Репетитор не пришёл', tone: 'neutral', icon: 'alert', student: 'Репетитор не пришёл', tutor: 'Неявка репетитора' },
  disputed: { headline: 'Открыт спор по уроку', tone: 'info', icon: 'flag', student: 'Спор по уроку', tutor: 'Спор по уроку' },
};

/** Full heading on the student booking receipt, from the same status vocabulary as lesson cards. */
export const lessonOutcomeTitle = (status: Lesson['status']) => STATUS[status].headline;

export function LessonStatus({ lesson, role }: { lesson: Lesson; role: Role }) {
  const s = STATUS[lesson.status];
  const now = useNow();
  const { live, overdue, ended } = lessonTiming(lesson, now);
  if (overdue) return <Status tone="neutral" icon="clock">Срок подтверждения истёк</Status>;
  if (ended && lesson.status === 'confirmed') return <Status tone="neutral" icon="clock">{role === 'tutor' ? 'Укажите итог' : 'Итог не указан'}</Status>;
  if (live) return <Status tone="info" icon="video">Идёт сейчас</Status>;
  return <Status tone={s.tone} icon={s.icon}>{role === 'tutor' ? s.tutor : s.student}</Status>;
}

export const lessonTitle = (l: Lesson) => (l.kind === 'intro' ? 'Бесплатное знакомство' : l.subject);
export function studentLessonListPath(lesson: Pick<Lesson, 'status' | 'start' | 'durationMin'>, now: number) {
  const active = lesson.status === 'pending' || lesson.status === 'confirmed';
  return active && Date.parse(lesson.start) + lesson.durationMin * 60_000 > now
    ? '/me/lessons' : '/me/lessons?scope=past';
}

export const lessonHref = (l: Lesson, role: Role) => (role === 'tutor' ? `/tutor/lessons/${l.id}` : `/me/lessons/${l.id}`);

/** Карточка урока в списках ученика и репетитора. */
export function LessonCard({ lesson, role, actions, from, archiveDate = false }: { lesson: Lesson; role: Role; actions?: ReactNode; from?: string; archiveDate?: boolean }) {
  const now = useNow();
  const when = archiveDate ? archivedLessonWhenLabel(lesson.start) : lessonWhenLabel(lesson.start);
  const who = role === 'tutor' ? { name: lesson.studentName, photo: lesson.studentPhoto } : { name: lesson.tutorName, photo: lesson.tutorPhoto };
  return (
    <article className="lesson trk-lesson">
      <Link className="trk-lesson-link" to={lessonHref(lesson, role)} state={from ? { from } : undefined} aria-label={`${lessonTitle(lesson)}, ${when}`} />
      <div className="lesson-when"><b className="tn"><time dateTime={lesson.start}>{when}</time></b><span>{lesson.subject} · {minutes(lesson.durationMin)}{lesson.kind === 'intro' && ' · Бесплатное знакомство'}</span></div>
      <Person name={who.name} photo={who.photo} sub={lesson.status === 'pending' && lesson.confirmBy && role === 'tutor' && !lessonTiming(lesson, now).overdue ? <>Ответьте до <time dateTime={lesson.confirmBy}>{lessonWhenLabel(lesson.confirmBy)}</time></> : lesson.kind === 'intro' ? undefined : lessonFee(role === 'tutor' ? lesson.tutorPrice : lesson.price)} />
      <div className="trk-lesson-status"><LessonStatus lesson={lesson} role={role} /></div>
      {actions && <div className="trk-lesson-actions">{actions}</div>}
    </article>
  );
}

/* ---------- Выбор времени ---------- */

/**
 * Календарь записи: дни сверху, время ниже. Один компонент для анкеты, записи, переноса и откликов.
 * slots — свободные и занятые окна от сервера, value — выбранное начало (ISO).
 */
export function SlotPicker({ slots, value, values, dayHint, onChange, onDayChange, days = 7, loading, showTimezone = true, timezoneInToolbar = false, dayError, dayErrorRef }: { slots: Slot[]; value: string | null; /** Несколько выбранных окошек: тогда подсвечиваются все. */ values?: string[]; /** День для показа после сброса времени; не отмечает слот выбранным. */ dayHint?: string; onChange: (start: string) => void; onDayChange?: () => void; days?: number; loading?: boolean; showTimezone?: boolean; timezoneInToolbar?: boolean; dayError?: string; dayErrorRef?: Ref<HTMLSpanElement> }) {
  // занятое время не показываем вовсе: только свободные слоты и дни, где они есть
  const byDay = useMemo(() => {
    const map = new Map<string, Slot[]>();
    const seen = new Set<string>();
    for (const s of [...slots].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
      if (!s.available || seen.has(s.start)) continue;
      seen.add(s.start);
      const key = bookingDayKey(s.start);
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.entries()].slice(0, days);
  }, [slots, days]);
  const visibleDay = value ?? dayHint;
  const selectedDay = visibleDay ? bookingDayKey(visibleDay) : null;
  const [day, setDay] = useState<string | null>(null);
  const current = [day, selectedDay].find((key) => byDay.some(([available]) => available === key)) ?? byDay[0]?.[0] ?? null;
  const list = byDay.find(([k]) => k === current)?.[1] ?? [];

  const panelId = useId();
  const dateLens = useChoiceLens(current, !loading && !!current);
  const markDayFocus = useRovingTabFocus();
  const timeLens = useChoiceLens(values ?? value ?? current, !loading && !!current);

  // The chosen day may be outside the visible strip after navigating to booking.
  // Scroll only the strip, never the page or modal containing the picker.
  const activeDate = useRef<HTMLButtonElement>(null);
  const [dateNavigation, setDateNavigation] = useState({ previous: false, next: false });
  const syncDateNavigation = (strip: HTMLElement) => {
    const previous = strip.scrollLeft > 1;
    const next = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1;
    setDateNavigation((old) => old.previous === previous && old.next === next ? old : { previous, next });
  };
  useEffect(() => {
    const button = activeDate.current;
    const strip = button?.parentElement;
    if (!button || !strip) return;
    const reveal = () => {
      // Keep every visible capsule at the shared 52px size. Distribute only
      // the space between full dates: the next date begins past the edge,
      // not as a clipped sliver. Use layout units even under desktop zoom.
      const css = getComputedStyle(strip);
      const insetSize = (Number.parseFloat(css.paddingInlineStart) || 0) + (Number.parseFloat(css.paddingInlineEnd) || 0);
      const baseGap = Number.parseFloat(css.getPropertyValue('--s2')) || 8;
      const minGap = baseGap / 2;
      const available = strip.clientWidth - insetSize;
      const count = strip.querySelectorAll('.date').length;
      const whole = Math.max(1, Math.floor((available + minGap) / (button.offsetWidth + minGap)));
      const gap = count >= whole && whole > 1
        ? Math.max(minGap, Math.floor((available - whole * button.offsetWidth) / (whole - 1) * 100) / 100)
        : baseGap;
      strip.style.setProperty('--slot-date-gap', `${gap}px`);
      const dayBounds = button.getBoundingClientRect();
      const bounds = strip.getBoundingClientRect();
      const inset = Number.parseFloat(getComputedStyle(strip).scrollPaddingInlineStart) || 0;
      if (dayBounds.left < bounds.left + inset) strip.scrollLeft += dayBounds.left - bounds.left - inset;
      else if (dayBounds.right > bounds.right - inset) strip.scrollLeft += dayBounds.right - bounds.right + inset;
      syncDateNavigation(strip);
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const resize = new ResizeObserver(reveal);
    resize.observe(strip);
    return () => resize.disconnect();
  }, [current, loading, byDay.length]);

  if (loading) return <div className="trk-slot-skel" aria-busy="true"><span className="skel" /><span className="skel" /></div>;
  if (!byDay.length) return <p className="muted">Свободного времени на ближайшие дни нет. Напишите репетитору или загляните позже.</p>;
  const spansMonths = byDay[0][0].slice(0, 7) !== byDay[byDay.length - 1][0].slice(0, 7);
  const hasHiddenDates = dateNavigation.previous || dateNavigation.next;
  const dateLabel = list[0] && <span className="sm muted" aria-live="polite">{bookingDayLabel(list[0].start)}</span>;
  const turnDates = (direction: -1 | 1) => {
    const strip = dateLens.host.ref.current;
    if (!strip || !(direction === -1 ? dateNavigation.previous : dateNavigation.next)) return;
    strip.scrollBy({ left: direction * strip.clientWidth * 0.8, behavior: 'instant' });
  };

  return (
    <div className="trk-slots">
      {(hasHiddenDates || timezoneInToolbar) && <div className="trk-date-toolbar">
        {timezoneInToolbar ? <span className="sm trk-tz">Время по МСК</span> : dateLabel}
        {hasHiddenDates && <div className="trk-date-arrows">
          <button type="button" className="trk-iconbtn trk-round" aria-controls={`dates-${panelId}`} aria-label="Предыдущие даты" aria-disabled={!dateNavigation.previous} onClick={() => turnDates(-1)}><Icon name="back" size={16} /></button>
          <button type="button" className="trk-iconbtn trk-round" aria-controls={`dates-${panelId}`} aria-label="Следующие даты" aria-disabled={!dateNavigation.next} onClick={() => turnDates(1)}><Icon name="right" size={16} /></button>
        </div>}
      </div>}
      {dayError && <span id={`error-${panelId}`} className="trk-error" tabIndex={-1} ref={dayErrorRef}>{dayError}</span>}
      <div className="dates trh-dates trk-optic-choices" role="tablist" id={`dates-${panelId}`} aria-label="День" {...dateLens.host} onScroll={(event) => syncDateNavigation(event.currentTarget)}>
        {dateLens.indicator}
        {byDay.map(([key, items], index) => {
          const date = bookingDayParts(items[0].start);
          const monthBoundary = spansMonths && (index === 0 || byDay[index - 1][0].slice(0, 7) !== key.slice(0, 7));
          return (
            <button key={key} ref={key === current ? activeDate : undefined} type="button" role="tab" id={`${panelId}-${key}`} aria-controls={panelId} data-choice={key} aria-selected={key === current} aria-describedby={key === current && dayError ? `error-${panelId}` : undefined} tabIndex={key === current ? 0 : -1} aria-label={bookingDayLabel(items[0].start)} className={`date${key === current ? ' sel' : ''}`} onKeyDown={(event) => {
                const next = onChoiceTabKey(event);
                if (next) markDayFocus(next);
              }} onClick={() => { if (key !== current) onDayChange?.(); setDay(key); }}>
              <small>{monthBoundary ? date.month : date.weekday}</small><b>{date.day}</b>
            </button>
          );
        })}
      </div>
      {!hasHiddenDates && !timezoneInToolbar && dateLabel}
      <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${current}`} className="slots trh-slots trk-optic-choices" {...timeLens.host} style={{...timeLens.host.style, '--slot-count': list.length} as CSSProperties}>
        {timeLens.indicator}
        {list.map((s) => (
          <button key={s.start} data-choice={s.start} type="button" className={`slot${(values ? values.includes(s.start) : s.start === value) ? ' sel' : ''}`} aria-pressed={values ? values.includes(s.start) : s.start === value} onClick={() => onChange(s.start)}>
            {bookingTimeLabel(s.start)}
          </button>
        ))}
      </div>
      {showTimezone && <span className="sm trk-tz"><Icon name="globe" />Время по МСК</span>}
    </div>
  );
}

/* ---------- Сообщения ---------- */

export function Bubble({ mine, system, text, at }: { mine?: boolean; system?: boolean; text: string; at?: string }) {
  if (system) return <div className="bubble b-sys">{text}</div>;
  return <div className={`bubble ${mine ? 'b-out' : 'b-in'}`}>{text}{at && <small>{timeLabel(at)}</small>}</div>;
}
