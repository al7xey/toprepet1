import { publishedReviewPath } from '../lib/review-anchor';
import { newPasswordError, passwordLengthMessage, passwordTooLong } from '../lib/password';
import { SIGNUP_TERMS_VERSION } from '../lib/signup-terms';
import { teachers } from '../../entities/teacher';
import { PRICE } from '../../shared/config/site';
import { studyExamples } from '../../shared/config/public-data';
import teacherPhotos from '../../shared/config/teacher-photos.json';
import { publicAssetPath, publicAssetSrcSet } from '../../shared/lib/public-assets';
import { optimizeImage } from '../lib/images';
import { rejectionReason } from '../lib/document-rejection';
import { TUTOR_MATERIAL_COUNT_LIMIT, ASSISTANT_MESSAGE_LIMIT, CHAT_MESSAGE_LIMIT, REQUEST_DESCRIPTION_LIMIT, RESPONSE_MESSAGE_LIMIT, REVIEW_REPLY_LIMIT, textLength } from '../lib/request-limits';
import * as helper from '../lib/assistant-rules';
import { studentLessonOverlap } from '../lib/lesson-overlap';
import { bookingDayKey, bookingTimeLabel } from '../lib/format';
import { ApiError, type Api } from './contract';
import { STUDY_TOPIC_LIMIT, type StudyResult, studyApi, studyTopicKey, studyTopicsForSubjects } from './study';
import type {
  AdminProfile, AdminMetrics, ChatReport, AssistantMessage, AssistantThread, Card, HistoryShare, LessonRecord, ReadyTutor, SharedStudentHistory, TutorMaterial, LearningSummary, Conversation, Dispute, Id, Lesson, Message, Notification, PaymentRecord, PayoutSettings, Review,
  ScheduleException, StudyRequest, RequestResponse, Tutor, TutorDocument, TutorProfileDraft, User, WeekSchedule,
} from './types';
import { LESSON_MINUTES } from './types';
import { studentPriceOf } from './pricing';
export { studentPriceOf } from './pricing';

/**
 * Моковый бэкенд в браузере. Повторяет правила продукта, чтобы экраны вели себя как с настоящим сервером:
 * мгновенная запись из расписания, отдельное подтверждение записи по отклику и прямая оплата.
 * Состояние хранится в localStorage, сбросить: localStorage.removeItem('toprepet-mock').
 */

const KEY = 'toprepet-mock-v5';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FEE = 0;

const noticeWhen = (start: string) => `${bookingDayKey(start).split('-').reverse().join('.')} в ${bookingTimeLabel(start)} МСК`;
const confirmedNotice = (l: Pick<Lesson, 'subject' | 'tutorName' | 'start'>) => `${l.subject} · ${l.tutorName} · ${noticeWhen(l.start)}`;


// Distinct demo prices make range filters and sorting useful across subjects.
const DEMO_PRICES: Record<string, number> = {
  'anna-sokolova': 1500,
  'dmitry-volkov': 1800,
  'ekaterina-morozova': 1200,
  'alexander-kuznetsov': 2200,
  'maria-lebedeva': 1400,
  'mikhail-orlov': 1600,
  'viktoria-pavlova': 1900,
  'artem-nikitin': 1100,
  'olga-vasilyeva': 1300,
  'sofia-alekseeva': 900,
};
/** Вход тестового репетитора: имя в латинице из id анкеты, пароль demo. */
export const demoLogin = (id: string) => `${id.split('-')[0]}@toprepet.ru`;
const demoPrice = (id: string, index: number) => DEMO_PRICES[id] ?? 5000 + index * 500;

/** Недельное расписание по умолчанию: будни вечером и суббота днём. Другие репетиторы в демо работают по нему же. */
const DEFAULT_WEEK: WeekSchedule = { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, intervals: weekday <= 5 ? [{ from: '17:00', to: '21:00' }] : weekday === 6 ? [{ from: '10:00', to: '14:00' }] : [] })) };
const EMPTY_WEEK: WeekSchedule = { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, intervals: [] })) };
const NO_PAYOUT: PayoutSettings = { inn: '', cardLast4: null, selfEmployedConfirmed: false };

function profileOf(t: Tutor): TutorProfileDraft {
  return {
    name: t.name, headline: t.headline, about: t.intro, approach: t.approach, subjects: t.subjects, studyTopicKeys: [], levels: [], experience: t.experience, education: t.achievements,
    price: t.price, introMinutes: t.introMinutes, durations: [LESSON_MINUTES], photo: t.photo || null, status: t.status, slug: t.id,
  };
}

type Photos = Record<string, { src: string; srcSet: string }>;
const photos = teacherPhotos as Photos;

function seedTutors(variedPrices = true): Tutor[] {
  return teachers.map((t, index) => ({
    id: t.id,
    name: t.name,
    photo: t.photo,
    photoSrcSet: photos[t.id] ? publicAssetSrcSet(photos[t.id].srcSet) : undefined,
    headline: t.role,
    subjects: t.cardSubjects.split(' / '),
    cardSubjects: t.cardSubjects,
    helpTopics: [...t.helpTopics],
    experience: t.experience,
    intro: t.intro,
    approach: t.approach,
    achievements: t.achievements.map((a) => ({ ...a })),
    price: variedPrices ? demoPrice(t.id, index) : PRICE,
    studentPrice: studentPriceOf(variedPrices ? demoPrice(t.id, index) : PRICE),
    introMinutes: [20, 30, 15][index % 3],
    rating: null,
    reviewsCount: 0,
    status: 'published',
    timezone: 'Europe/Moscow',
    // анкеты демо вымышленные: отметка появляется только после проверки документов в админке
    documentsVerified: false,
  }));
}

type StoredChatReport = Omit<ChatReport, 'assignedToMe'> & { reporterId: Id; assigneeId: Id | null };

interface State {
  chatReports?: StoredChatReport[];
  reportRequestIds?: Record<Id, { conversationId: Id; reporterId: Id; requestId: string }>;
  profileReview?: Record<Id, { submittedAt: string; reviewedAt?: string }>;
  contactedChats?: Id[];
  demoPricesSeeded?: boolean;
  deletionRequests?: Record<Id, string>;
  /** Только успешные регистрации в моке. Для старых записей квитанция неизвестна. */
  signupReceipts?: Record<Id, { registeredAt: string; version: string; acceptedAt: string }>;
  onboardingAnswers?: Record<Id, { forWhom: string; subjects: string[]; goal: string }>;
  directPaymentsSeeded?: boolean;
  demoReviewsSeeded?: boolean;
  sessionUserId: Id | null;
  users: (User & { password: DemoPassword })[];
  tutors: Tutor[];
  lessons: Lesson[];
  requests: StudyRequest[];
  responses: RequestResponse[];
  conversations: Conversation[];
  messages: Message[];
  messageRequestIds?: Record<Id, string>;
  cards: (Card & { userId: Id })[];
  payments: (PaymentRecord & { userId: Id })[];
  notifications: (Notification & { userId: Id })[];
  reviews: Review[];
  disputes: Dispute[];
  /** Данные кабинета репетитора хранятся по id анкеты. */
  weeks: Record<Id, WeekSchedule>;
  exceptions: Record<Id, ScheduleException[]>;
  lessonRequests?: Record<Id, Id>;
  bookingRetries?: Record<Id, Record<string, { lessonId: Id; fingerprint: string }>>;
  materialCreateReceipts?: Record<Id, Record<string, { materialId: Id; fingerprint: string }>>;
  documents: Record<Id, TutorDocument[]>;
  profiles: Record<Id, TutorProfileDraft>;
  payouts: Record<Id, PayoutSettings>;
  seq: number;
  favoriteTutorIds?: Record<Id, Id[]>;
  /** Учебная история, избранное, «готов сейчас» и материалы. */
  learning?: { records: (LessonRecord & { studentId: Id })[]; shares: (HistoryShare & { studentId: Id; revoked?: boolean })[]; ready: Record<Id, string>; materials: Record<Id, TutorMaterial[]> };
  /** Разговоры с помощником: у каждого ученика свои. */
  studyResults?: Record<Id, StudyResult[]>;
  assistant?: { threads: (AssistantThread & { userId: Id; state: helper.AssistantState })[]; messages: (Omit<AssistantMessage, 'tutors'> & { threadId: Id; matches: helper.Match[] })[] };
  /** Для какой почты запрошено письмо со сбросом пароля (в моке письма нет). */
  resetFor?: string | null;
}

const iso = (ms: number) => new Date(ms).toISOString();
/** Demo lessons and availability use the same Moscow dates as the tutor editor. */
const moscowMidnight = (ms: number) => Date.parse(`${bookingDayKey(new Date(ms))}T00:00:00+03:00`);
const at = (days: number, hour: number) => moscowMidnight(Date.now()) + days * DAY + hour * HOUR;

function seed(): State {
  const now = Date.now();
  const tutors = seedTutors();
  const anastasia = tutors.find((t) => t.id === 'ekaterina-morozova')!;
  const student: User & { password: DemoPassword } = { id: 'u-student', role: 'student', name: 'Ольга', email: 'olga@mail.ru', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true, password: 'demo' };
  const tutor: User & { password: DemoPassword } = { id: 'u-tutor', role: 'tutor', name: anastasia.name, email: 'ekaterina@toprepet.ru', emailVerified: true, timezone: 'Europe/Moscow', tutorId: anastasia.id, onboarded: true, password: 'demo' };
  const admin: User & { password: DemoPassword } = { id: 'u-admin', role: 'admin', name: 'Поддержка', email: 'admin@toprepet.ru', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true, password: 'demo' };
  const lesson = (id: string, t: Tutor, start: number, status: Lesson['status'], extra: Partial<Lesson> = {}): Lesson => ({
    id, kind: 'regular', tutorId: t.id, tutorName: t.name, tutorPhoto: t.photo, studentId: student.id, studentName: student.name,
    subject: t.subjects[0], start: iso(start), durationMin: 60, status, price: t.studentPrice, tutorPrice: t.price,
    payment: status === 'pending' ? 'hold' : status === 'confirmed' ? 'captured' : status === 'completed' ? 'paid_out' : 'refunded',
    confirmBy: status === 'pending' ? iso(Math.min(start - 2 * HOUR, now + DAY)) : undefined,
    meetingUrl: null, moveProposal: null, reviewId: null, disputeId: null, seriesId: null, ...extra,
  });
  const firstConfirmed = lesson('l-1', anastasia, at(1, 19), 'confirmed');
  const lessons: Lesson[] = [
    firstConfirmed,
    lesson('l-2', anastasia, at(3, 19), 'pending'),
    lesson('l-3', tutors[1], at(5, 17), 'confirmed', { kind: 'intro', price: 0, tutorPrice: 0, payment: 'none', durationMin: tutors[1].introMinutes, subject: tutors[1].subjects[0] }),
    lesson('l-4', anastasia, at(-2, 19), 'completed'),
    lesson('l-5', anastasia, at(-9, 19), 'completed', { reviewId: null }),
    lesson('l-7', anastasia, now - 3 * HOUR, 'completed', { payment: 'captured' }),
    lesson('l-6', tutors[5], at(-5, 16), 'cancelled', { cancelledBy: 'student', cancelReason: 'Заболел ребёнок', payment: 'refunded' }),
  ];
  const conv = (id: string, t: Tutor, last: string, unread: number, ago: number): Conversation => ({
    id, peerName: t.name, peerPhoto: t.photo, peerRole: 'tutor', lastMessage: last, updatedAt: iso(now - ago), unread, tutorId: t.id, studentId: student.id,
  });
  const conversations = [conv('c-1', anastasia, 'Отлично, тогда до четверга!', 1, 2 * HOUR), conv('c-2', tutors[1], 'Здравствуйте! Знакомство подтверждено.', 0, DAY)];
  const msg = (id: string, c: string, author: Id | null, text: string, ago: number, kind: Message['kind'] = 'text'): Message => ({ id, conversationId: c, authorId: author, kind, text, at: iso(now - ago) });
  const messages: Message[] = [
    msg('m-1', 'c-1', null, 'Новая запись: урок английского, Ольга', 26 * HOUR, 'event'),
    msg('m-2', 'c-1', student.id, 'Здравствуйте! Хотим подтянуть грамматику перед контрольной.', 25 * HOUR),
    msg('m-3', 'c-1', tutor.id, 'Здравствуйте! Хорошо, начнём с повторения времён. Пришлите, пожалуйста, тему контрольной.', 24 * HOUR),
    msg('m-4', 'c-1', null, 'Урок подтверждён', 23 * HOUR, 'event'),
    { ...msg('m-5', 'c-1', tutor.id, 'Отлично, тогда до четверга!', 2 * HOUR), read: false },
    msg('m-6', 'c-2', null, 'Новая запись: бесплатное знакомство, Ольга', 30 * HOUR, 'event'),
    msg('m-7', 'c-2', tutors[1].id, 'Здравствуйте! Знакомство подтверждено.', DAY),
  ];
  const request: StudyRequest = {
    id: 'r-1', studentId: student.id, studentName: student.name, subject: 'Математика', goal: 'Подготовка к ОГЭ', level: '9 класс', budgetMax: 1800,
    schedule: ['Будни вечером'], description: 'Нужно подтянуть геометрию и вторую часть ОГЭ. Удобно 2 раза в неделю.', status: 'open',
    createdAt: iso(now - 2 * DAY), expiresAt: iso(now + 12 * DAY), responsesCount: 2,
  };
  const openRequests: StudyRequest[] = [
    request,
    { ...request, id: 'r-2', studentId: 'u-other', studentName: 'Ирина', subject: 'Английский язык', goal: 'Разговорный английский', level: 'Взрослый, A2', budgetMax: 2000, schedule: ['Выходные'], description: 'Хочу свободнее говорить на работе, нужна разговорная практика.', responsesCount: 1, createdAt: iso(now - DAY) },
    { ...request, id: 'r-3', studentId: 'u-other2', studentName: 'Сергей', subject: 'Английский язык', goal: 'Домашние задания', level: '6 класс', budgetMax: null, schedule: ['Будни днём'], description: 'Помогите сыну с домашними заданиями по английскому.', responsesCount: 0, createdAt: iso(now - 5 * HOUR) },
  ];
  const resp = (id: string, t: Tutor, message: string, ago: number): RequestResponse => ({
    id, requestId: 'r-1', tutorId: t.id, tutorName: t.name, tutorPhoto: t.photo, tutorRating: t.rating, price: t.studentPrice, message,
    slots: [iso(at(2, 18)), iso(at(4, 18))], status: 'sent', createdAt: iso(now - ago),
  });
  const ervan = tutors.find((t) => t.subjects.includes('Математика')) ?? tutors[0];
  const daria = tutors.find((t) => t.id === 'alexander-kuznetsov') ?? tutors[1];
  const responses = [
    resp('rr-1', ervan, 'Готовлю к ОГЭ третий год. Начнём с диагностики и составим план по геометрии.', 20 * HOUR),
    resp('rr-2', daria, 'Могу два раза в неделю вечером. Разберём вторую часть на примерах прошлых лет.', 6 * HOUR),
  ];
  const note = (id: string, userId: Id, kind: Notification['kind'], title: string, text: string, ago: number, link: string | null, read = false): Notification & { userId: Id } =>
    ({ id, userId, kind, title, text, at: iso(now - ago), read, link });
  return {
    sessionUserId: null,
    users: [student, tutor, admin, ...tutors.filter((t) => t.id !== anastasia.id).map((t): User & { password: DemoPassword } => (
      { id: `u-${t.id}`, role: 'tutor', name: t.name, email: demoLogin(t.id), emailVerified: true, timezone: 'Europe/Moscow', tutorId: t.id, onboarded: true, password: 'demo' }))],
    tutors,
    lessons,
    requests: openRequests,
    responses,
    conversations,
    messages,
    cards: [{ id: 'card-1', userId: student.id, brand: 'МИР', last4: '4417', primary: true }],
    payments: [
      { id: 'p-1', userId: student.id, lessonId: 'l-2', title: `Урок с ${anastasia.name}`, amount: anastasia.studentPrice, kind: 'hold', at: iso(now - 3 * HOUR), cardLast4: '4417' },
      { id: 'p-2', userId: student.id, lessonId: 'l-1', title: `Урок с ${anastasia.name}`, amount: anastasia.studentPrice, kind: 'charge', at: iso(now - DAY), cardLast4: '4417' },
      { id: 'p-3', userId: student.id, lessonId: 'l-6', title: `Урок с ${tutors[5].name}`, amount: tutors[5].studentPrice, kind: 'refund', at: iso(now - 5 * DAY), cardLast4: '4417' },
    ],
    notifications: [
      note('n-1', student.id, 'lesson', 'Урок подтверждён', confirmedNotice(firstConfirmed), 23 * HOUR, '/me/lessons/l-1'),
      note('n-2', student.id, 'request', 'Новый отклик на заявку', 'По заявке «Математика» откликнулись 2 репетитора', 6 * HOUR, '/me/requests/r-1'),
      note('n-3', student.id, 'message', 'Новое сообщение', `${anastasia.name}: Отлично, тогда до четверга!`, 2 * HOUR, '/me/chats/c-1'),
      note('n-4', tutor.id, 'lesson', 'Новая запись', 'Новая запись от Ольги. Подтвердите до срока.', 3 * HOUR, '/tutor/lessons/l-2'),
      note('n-5', tutor.id, 'request', 'Новая заявка по вашему предмету', 'Английский язык, разговорная практика', DAY, '/tutor/requests/r-2', true),
    ],
    reviews: [],
    disputes: [],
    weeks: { [anastasia.id]: structuredClone(DEFAULT_WEEK) },
    exceptions: {},
    documents: { [anastasia.id]: [{ id: 'd-1', revision: 1, title: 'Диплом бакалавра', status: 'approved' }, { id: 'd-2', revision: 1, title: 'Сертификат Cambridge FCE', status: 'checking' }] },
    profiles: { [anastasia.id]: profileOf(anastasia) },
    payouts: {},
    seq: 100,
  };
}

function syncDemoVerification(data: State) {
  for (const tutor of data.tutors) tutor.documentsVerified = (data.documents?.[tutor.id] ?? []).some(doc => doc.status === 'approved');
}

let state: State | null = null;
const hasStorage = () => typeof window !== 'undefined' && typeof localStorage !== 'undefined';

function addDemoReviews(data: State) {
  if (data.demoReviewsSeeded) return;
  const examples = [
    ['ekaterina-morozova', 'Марина', 'После занятий стало легче говорить по-английски. Разбираем темы спокойно и много практикуемся.'],
    ['maria-lebedeva', 'Сергей', 'Понятные объяснения и подробная обратная связь по сочинениям. Удалось разобраться со сложными темами.'],
  ];
  for (const [tutorId, author, text] of examples) {
    if (!data.tutors.some((tutor) => tutor.id === tutorId)) continue;
    data.reviews.push({ id: 'demo-review-' + tutorId, lessonId: 'demo-lesson-' + tutorId, tutorId, authorName: author, authorNote: 'Демонстрационный отзыв', rating: 5, text, status: 'published', createdAt: iso(Date.now() - 3 * DAY), reply: 'Спасибо за отзыв! Рада вашим успехам.' });
    const tutor = data.tutors.find((item) => item.id === tutorId)!;
    const reviews = data.reviews.filter((item) => item.tutorId === tutorId && item.status === 'published');
    tutor.reviewsCount = reviews.length;
    tutor.rating = Math.round(reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length * 10) / 10;
  }
  data.demoReviewsSeeded = true;
}

function load(): State {
  if (state) return state;
  if (hasStorage()) {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        state = JSON.parse(raw) as State;
        for (const doc of Object.values(state.documents ?? {}).flat()) doc.revision ??= 1;
        // Keep saved demo media valid when Pages moves from /preview/ to the repository root.
        const relocate = (value: string): string => value.replace(/\/toprepet1\/preview\/images\//g, publicAssetPath('/images/'));
        state = JSON.parse(relocate(JSON.stringify(state))) as State;
        // состояние из старых версий: у анкет нет отметки о проверке документов
        syncDemoVerification(state);
        if (!state.tutors.some((tutor) => tutor.id === 'grigory-demo')) {
          const grigory = seedTutors().find((tutor) => tutor.id === 'grigory-demo');
          if (grigory) {
            state.tutors.push(grigory);
            save();
          }
        }
        addDemoReviews(state);
        if (!state.demoPricesSeeded) {
          // Only migrate the old default: preserve edited profiles and agreed lesson prices.
          state.tutors.forEach((tutor, index) => {
            if (!(tutor.id in DEMO_PRICES) || tutor.price !== PRICE) return;
            tutor.price = demoPrice(tutor.id, index);
            tutor.studentPrice = studentPriceOf(tutor.price);
            const profile = state!.profiles[tutor.id];
            if (profile?.price === PRICE) profile.price = tutor.price;
          });
          state.demoPricesSeeded = true;
          save();
        }
        if (!state.directPaymentsSeeded) {
          state.tutors.forEach((tutor) => { tutor.studentPrice = tutor.price; });
          state.directPaymentsSeeded = true;
          save();
        }
        return state;
      }
    } catch { /* повреждённые данные: начинаем заново */ }
  }
  state = seed();
  syncDemoVerification(state);
  state.demoPricesSeeded = true;
  state.directPaymentsSeeded = true;
  addDemoReviews(state);
  return state;
}
// Local demo only. A verifier avoids keeping a reusable secret on shared devices;
// browser state is editable and never serves as authentication for the real API.
type DemoPassword = string | { salt: number[]; digest: number[] };
async function verifier(password: string, salt = crypto.getRandomValues(new Uint8Array(16))) {
  if (!crypto.subtle) throw new ApiError('Откройте демо через HTTPS или localhost', 400);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, key, 256);
  return { salt: [...salt], digest: [...new Uint8Array(bits)] };
}
async function matches(stored: DemoPassword, password: string) {
  if (passwordTooLong(password)) return false;
  if (typeof stored === 'string') return stored === password;
  const { digest } = await verifier(password, new Uint8Array(stored.salt));
  return digest.length === stored.digest.length && digest.every((byte, i) => byte === stored.digest[i]);
}
async function migratePasswords(s: State) {
  let changed = false;
  const defaults = new Set(['u-student', 'u-tutor', 'u-admin', ...seedTutors().filter((t) => t.id !== 'ekaterina-morozova').map((t) => 'u-' + t.id)]);
  for (const user of s.users) {
    const previous = user.password;
    // The bundled demo logins have a public, documented default password.
    if (typeof previous !== 'string' || (previous === 'demo' && defaults.has(user.id))) continue;
    const updated = await verifier(previous);
    if (user.password === previous) {
      user.password = updated;
      changed = true;
    }
  }
  if (changed) save();
}
function save() {
  if (!hasStorage() || !state) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* приватный режим */ }
}

const demoLatency = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
const nextId = (prefix: string) => { const s = load(); s.seq += 1; return `${prefix}-${s.seq}`; };
const fail = (message: string, status = 400, code?: string): never => { throw new ApiError(message, status, code); };
const adminUserId = () => load().users.find((u) => u.role === 'admin')?.id;

function me(): User & { password: DemoPassword } {
  const s = load();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) fail('Войдите, чтобы продолжить', 401);
  return user as User & { password: DemoPassword };
}
const publicUser = (u: User & { password?: DemoPassword }): User => { const { password: _p, ...rest } = u; return rest; };
const myTutor = () => { const u = me(); const t = load().tutors.find((x) => x.id === u.tutorId); if (!t) fail('Анкета не найдена', 404); return t as Tutor; };
const ASSISTANT_GREETING = 'Привет! Я ИИ-помощник. Помогу разобраться с заданием по школьному предмету или подобрать репетитора. С чем начнём?';
const ASSISTANT_SEARCH = /репетитор|подбер|подобр|преподавател|заниматься|занятия по|найти учител|найти урок/i;
const ASSISTANT_OFFLINE = 'Сейчас не получается связаться с нейросетью. Попробуйте написать чуть позже.';
const assistantOf = () => { const s = load(); s.assistant ??= { threads: [], messages: [] }; return s.assistant; };
const threadView = (t: AssistantThread & { state?: unknown; userId?: Id }): AssistantThread => ({ id: t.id, title: t.title, createdAt: t.createdAt, updatedAt: t.updatedAt, lastText: t.lastText, matchedCount: t.matchedCount, requestId: t.requestId });
const myThread = (id: Id) => { const u = me(); const t = assistantOf().threads.find((x) => x.id === id && x.userId === u.id); if (!t) fail('Разговор не найден', 404); return t as NonNullable<typeof t>; };
type StoredAssistantMessage = NonNullable<State['assistant']>['messages'][number];
const assistantMessageView = (m: StoredAssistantMessage): AssistantMessage => {
  const published = load().tutors;
  const { threadId: _threadId, matches, ...rest } = m;
  return { ...rest, tutors: matches.flatMap((x) => { const tutor = published.find((t) => t.id === x.tutorId && visibleInDemo(t)); return tutor && (m.draft?.budgetMax == null || tutor.studentPrice <= m.draft.budgetMax) ? [{ tutor: tutor as Tutor, reasons: x.reasons }] : []; }) };
};
const messagesOf = (threadId: Id) => assistantOf().messages.filter((m) => m.threadId === threadId).map(assistantMessageView);
const learningOf = () => { const s = load(); s.learning ??= { records: [], shares: [], ready: {}, materials: {} }; return s.learning; };
const LONG = 3000;
const need = (value: string, limit = LONG, required = false) => { const v = (value ?? '').trim(); if (required && !v) fail('Заполните обязательное поле'); if (v.length > limit) fail(`Слишком длинный текст: до ${limit} символов`); return v; };
/** Занятие для участника: чужие выглядят как несуществующие. */
const lessonFor = (id: Id) => { const u = me(); const l = load().lessons.find((x) => x.id === id); const isStudent = l?.studentId === u.id; const isTutor = !!l && !!u.tutorId && l.tutorId === u.tutorId; if (!l || (!isStudent && !isTutor)) fail('Занятие не найдено', 404); return { lesson: l as Lesson, isStudent, isTutor, user: u }; };
const recordView = (r: LessonRecord & { studentId?: Id }, viewer: 'student' | 'tutor'): LessonRecord => { const { studentId: _s, ...rest } = r; return { ...rest, plan: viewer === 'tutor' || r.planShared ? r.plan : '' }; };
const blankRecord = (l: Lesson): LessonRecord & { studentId: Id } => ({ id: nextId('lr'), lessonId: l.id, subject: l.subject, lessonStart: l.start, tutorId: l.tutorId, tutorName: l.tutorName, covered: '', difficulties: '', nextTask: '', taskStatus: 'none', studentAnswer: '', tutorFeedback: '', plan: '', planShared: false, updatedAt: iso(Date.now()), studentId: l.studentId });
const recordOf = (lessonId: Id) => learningOf().records.find((r) => r.lessonId === lessonId);
const myRecords = () => { const u = me(); return learningOf().records.filter((r) => r.studentId === u.id && r.covered).sort((a, b) => b.lessonStart.localeCompare(a.lessonStart)); };
// Availability may be changed in another Pages tab. Refresh just that shared
// demo field; never replace the active tab's session or its unsaved state.
function syncReadyFromStorage() {
  if (!hasStorage()) return;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const marks: unknown = JSON.parse(raw)?.learning?.ready;
    if (marks && typeof marks === 'object' && !Array.isArray(marks))
      learningOf().ready = Object.fromEntries(Object.entries(marks).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch { /* Private sessions keep the in-memory demo value. */ }
}
const readyUntil = (tutorId: Id) => { const until = learningOf().ready[tutorId]; return until && new Date(until).getTime() > Date.now() ? until : null; };
const shareView = (s: HistoryShare & { studentId?: Id; revoked?: boolean }): HistoryShare => ({ id: s.id, tutorId: s.tutorId, tutorName: s.tutorName, tutorPhoto: s.tutorPhoto, recordIds: s.recordIds, records: learningOf().records.filter(r => r.studentId === s.studentId && s.recordIds.includes(r.id)).sort((a,b) => b.lessonStart.localeCompare(a.lessonStart)).map(({id, subject, lessonStart}) => ({id, subject, lessonStart})), createdAt: s.createdAt });
function expireDemoLessons(s: State) {
  let changed = false;
  for (const lesson of s.lessons) {
    if (lesson.status !== 'pending' || !lesson.confirmBy || Date.parse(lesson.confirmBy) > Date.now()) continue;
    lesson.status = 'expired';
    lesson.moveProposal = null;
    changed = true;
  }
  if (changed) save();
}
const findLesson = (id: Id) => { const s = load(); expireDemoLessons(s); const l = s.lessons.find((x) => x.id === id); if (!l) fail('Урок не найден', 404); return l as Lesson; };
/** Урок глазами текущего пользователя: ученик не видит цену репетитора, репетитор — цену ученика (как у сервера). */
const viewOf = (l: Lesson): Lesson => {
  const s = load(); const u = s.users.find((x) => x.id === s.sessionUserId);
  if (u?.role === 'student') return { ...l, tutorPrice: l.price, meetingUrl: null };
  if (u?.role === 'tutor') return { ...l, price: l.tutorPrice, meetingUrl: null };
  return { ...l, meetingUrl: null };
};
const canSee = (l: Lesson) => { const u = me(); if (u.role === 'admin') return; if (l.studentId !== u.id && l.tutorId !== u.tutorId) fail('Нет доступа', 403); };
const notify = (userId: Id, n: Omit<Notification, 'id' | 'at' | 'read'>) => { load().notifications.unshift({ ...n, id: nextId('n'), at: iso(Date.now()), read: false, userId }); };
/** Короткая запись уведомления; пустой адресат (репетитора нет в демо) пропускаем. */
const note = (userId: Id | undefined, kind: Notification['kind'], title: string, text: string, link: string | null) => { if (userId) notify(userId, { kind, title, text, link }); };
const tutorUserId = (tutorId: Id) => load().users.find((u) => u.tutorId === tutorId)?.id;
const systemMessage = (tutorId: Id, studentId: Id, text: string) => {
  const s = load();
  const c = s.conversations.find((x) => x.tutorId === tutorId && x.studentId === studentId);
  if (!c) return;
  s.messages.push({ id: nextId('m'), conversationId: c.id, authorId: null, kind: 'event', text, at: iso(Date.now()) });
  c.lastMessage = text; c.updatedAt = iso(Date.now());
};
function chatRecipient(c: Conversation, authorId: Id) {
  const tutorSide = authorId !== c.studentId;
  const id = tutorSide ? c.studentId : tutorUserId(c.tutorId!);
  return id ? { id, link: `${tutorSide ? '/me' : '/tutor'}/chats/${c.id}` } : null;
}
function afterChatSend(s: State, c: Conversation, authorId: Id, name: string, text: string) {
  const contacted = (s.contactedChats ??= []);
  if (!contacted.includes(c.id)) contacted.push(c.id);
  const target = chatRecipient(c, authorId);
  if (target && s.messages.filter((m) => m.conversationId === c.id && m.authorId && m.authorId !== target.id && m.read === false).length === 1) {
    notify(target.id, { kind: 'message', title: 'Новое сообщение', text: `${name}: ${text.slice(0, 120)}`, link: target.link });
  }
}
function chatReportView({ reporterId: _reporter, assigneeId, ...entry }: StoredChatReport, adminId: Id): ChatReport {
  return { ...entry, assignedToMe: assigneeId === adminId };
}
const CONTACTS_MESSAGE = 'Телефоны, ссылки и мессенджеры в сообщениях запрещены. Обсуждайте занятия в чате TopRepet.';
/** Мягкая проверка на обмен контактами. Жёсткую проверку делает сервер. */
const hasContacts = (text: string) => /(?:\+?\d[\s().-]*){10,}/.test(text) || /https?:\/\/|\bt\.me\/|\bwa\.me\/|(?:^|\s)@[a-z0-9_]{3,}|\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i.test(text);
const checkReview = (rating: number, text: string) => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail('Поставьте оценку от 1 до 5');
  const content = need(text, 2000, true);
  if (hasContacts(content)) fail(CONTACTS_MESSAGE);
  return content;
};
function rejectDuplicate(item: StudyRequest) {
  if (load().requests.some(row => row.id !== item.id && row.studentId === item.studentId &&
    withExpiry(row).status === 'open' && row.subject.toLowerCase() === item.subject.toLowerCase() &&
    row.description.trim().toLowerCase() === item.description.trim().toLowerCase() &&
    row.level === item.level && row.goal === item.goal)) fail('Такая заявка уже опубликована', 409);
}
const withExpiry = (r: StudyRequest): StudyRequest => (r.status === 'open' && new Date(r.expiresAt).getTime() <= Date.now() ? { ...r, status: 'expired' } : r);
/** Диалог глазами текущего пользователя: репетитор видит имя ученика, ученик — репетитора. */
const peerView = (c: Conversation): Conversation => {
  const u = me();
  const s = load();
  const unread = s.messages.filter((m) => m.conversationId === c.id && m.authorId && m.authorId !== u.id && m.read === false).length;
  return u.role === 'tutor' ? { ...c, unread, peerName: s.users.find((x) => x.id === c.studentId)?.name ?? 'Ученик', peerPhoto: null, peerRole: 'student' } : { ...c, unread, profileVisible: s.tutors.some((t) => t.id === c.tutorId && visibleInDemo(t)) };
};
function visibleInDemo(tutor: Tutor) {
  return tutor.status === 'published' && !load().profiles[tutor.id]?.ownerPaused;
}
function openStudentConversation(tutorId: Id, fromReceivedOffer = false): Conversation {
  const u = me(); const s = load();
  if (u.role !== 'student') throw new ApiError('Нужен аккаунт ученика', 403);
  const existing = s.conversations.find((x) => x.tutorId === tutorId && x.studentId === u.id);
  if (existing) return existing;
  const tutor = s.tutors.find((x) => x.id === tutorId && (visibleInDemo(x) || (fromReceivedOffer && x.status === 'published')));
  if (!tutor) throw new ApiError('Анкета не найдена', 404);
  const chat: Conversation = { id: nextId('c'), peerName: tutor.name, peerPhoto: tutor.photo, peerRole: 'tutor', lastMessage: '', updatedAt: iso(Date.now()), unread: 0, tutorId, studentId: u.id };
  s.conversations.unshift(chat);
  return chat;
}
const myConversation = (id: Id): Conversation => {
  const u = me(); const c = load().conversations.find((x) => x.id === id);
  const mine = c && (u.role === 'student' ? c.studentId === u.id : u.role === 'tutor' ? c.tutorId === u.tutorId : true);
  if (!c || !mine) fail('Диалог не найден', 404);
  return c as Conversation;
};
const norm = (v: string) => v.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');

function slotsFor(tutor: Tutor, fromMs: number, days: number, durationMin = 60) {
  const s = load();
  const busy = s.lessons.filter((l) => l.tutorId === tutor.id && ['pending', 'confirmed'].includes(l.status)).map((l) => [Date.parse(l.start), Date.parse(l.start) + l.durationMin * 60_000]);
  const out: { start: string; available: boolean }[] = [];
  const base = moscowMidnight(fromMs);
  for (let d = 0; d < days; d += 1) {
    const midnight = base + d * DAY;
    const key = bookingDayKey(new Date(midnight));
    const day = new Date(key);
    const weekday = ((day.getUTCDay() + 6) % 7) + 1;
    const rule = (s.weeks[tutor.id] ?? DEFAULT_WEEK).days.find((x) => x.weekday === weekday);
    const exception = (s.exceptions[tutor.id] ?? []).find((x) => x.date === key);
    if (exception?.kind === 'off') continue;
    const spans = exception?.kind === 'replace' ? exception.intervals : [...(rule?.intervals ?? []), ...(exception?.kind === 'extra' ? exception.intervals : [])];
    const toMinutes = (v: string) => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
    const merged: [number, number][] = [];
    for (const [lo, hi] of spans.map(({ from, to }) => [toMinutes(from), toMinutes(to)]).sort((a, b) => a[0] - b[0])) {
      const prev = merged.at(-1);
      if (prev && lo <= prev[1]) prev[1] = Math.max(prev[1], hi);
      else merged.push([lo, hi]);
    }
    for (const [lo, hi] of merged) {
      for (let minute = lo; minute + durationMin <= hi; minute += 60) {
        const h = Math.floor(minute / 60);
        const ms = midnight + minute * 60_000;
        // у каждого репетитора своя «занятость», чтобы расписания отличались
        const taken = (day.getUTCDate() * 7 + h + tutor.id.length) % 5 === 0;
        out.push({ start: iso(ms), available: ms > Date.now() + 2 * HOUR && !busy.some(([lo, hi]) => lo < ms + durationMin * 60_000 && ms < hi) && !taken });
      }
    }
  }
  // интервалы могут пересекаться (обычное время и «другое время» в один день): один час показываем один раз
  const unique = new Map<string, { start: string; available: boolean }>();
  for (const slot of out.sort((a, b) => a.start.localeCompare(b.start))) if (!unique.has(slot.start)) unique.set(slot.start, slot);
  return [...unique.values()];
}


export function createMockApi(wait: (ms: number) => Promise<void> = demoLatency): Api {
  // Keep the browser's simulated transport delay independent of the product contract.
  const delay = async <T>(value: T, ms = 220): Promise<T> => {
    await wait(ms);
    return structuredClone(value);
  };
  const assistantHistory = () => {
    const { id, role } = me();
    if (role !== 'student') fail('Раздел для учеников', 403);
    return assistantOf().threads.filter((t) => t.userId === id).sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0,
    );
  };

  return {
    mode: 'mock',
    async recordHomepageVisit() { /* No network or visit tracking in demo. */ },
    async me() { const s = load(); await migratePasswords(s); const u = s.users.find((x) => x.id === s.sessionUserId); return delay(u ? publicUser(u) : null, 60); },
    async login(email, password) {
      if (passwordTooLong(password)) fail(passwordLengthMessage);
      const s = load();
      const u = s.users.find((x) => x.email === email.trim().toLowerCase());
      // Демо-аккаунты получают стартовый пароль при создании, не постоянное исключение.
      if (!u || !(await matches(u.password, password))) fail('Неверная почта или пароль');
      s.sessionUserId = (u as User).id; save();
      return delay(publicUser(u as User));
    },
    async loginWithYandex() { const s = load(); s.sessionUserId = 'u-student'; save(); return delay(publicUser(me())); },
    async signup({ role, name, email, password, termsVersion }) {
      const passwordError = newPasswordError(password);
      if (passwordError) fail(passwordError, 400, 'invalid_password');
      if (termsVersion !== SIGNUP_TERMS_VERSION) fail('Подтвердите актуальные правила регистрации');
      const encoded = await verifier(password);
      const s = load();
      if (s.users.some((u) => u.email === email.trim().toLowerCase())) fail('Аккаунт с этой почтой уже есть. Войдите или восстановите пароль.');
      const user = { id: nextId('u'), role, name: name.trim(), email: email.trim().toLowerCase(), emailVerified: true, timezone: 'Europe/Moscow', onboarded: false, password: encoded } as User & { password: DemoPassword };
      if (role === 'tutor') {
        const tutorId = nextId('t');
        user.tutorId = tutorId;
        const draft: Tutor = { id: tutorId, name: user.name, photo: '', headline: '', subjects: [], cardSubjects: '', helpTopics: [], experience: '', intro: '', approach: '', achievements: [], price: 0, studentPrice: 0, introMinutes: 0, rating: null, reviewsCount: 0, status: 'draft', timezone: 'Europe/Moscow' };
        s.tutors.push(draft); s.weeks[tutorId] = structuredClone(EMPTY_WEEK); s.profiles[tutorId] = profileOf(draft);
      }
      const registeredAt = iso(Date.now());
      (s.signupReceipts ??= {})[user.id] = { registeredAt, version: termsVersion, acceptedAt: registeredAt };
      s.users.push(user); s.sessionUserId = user.id; save();
      return delay(publicUser(user));
    },
    async logout() { load().sessionUserId = null; save(); return delay(undefined); },
    async requestPasswordReset(email) {
      if (!email.includes('@')) fail('Проверьте адрес почты');
      const s = load(); const known = s.users.some((u) => u.email === email.trim().toLowerCase());
      s.resetFor = known ? email.trim().toLowerCase() : null; save(); // как у сервера: ответ одинаковый, есть ли такая почта или нет
      return delay(undefined, 400);
    },
    async confirmPasswordReset(token, password) {
      // в моке подходит любой непустой токен после запроса письма; на сервере токен одноразовый, живёт два часа
      const s = load(); const user = s.users.find((u) => u.email === s.resetFor);
      if (!token.trim() || !user) fail('Ссылка устарела. Запросите письмо ещё раз.', 400, 'token');
      if (!password || passwordTooLong(password)) fail(password ? passwordLengthMessage : 'Введите пароль');
      const encoded = await verifier(password);
      if (!user || s.resetFor !== user.email) return fail('Ссылка устарела. Запросите письмо ещё раз.', 400, 'token');
      user.password = encoded; s.resetFor = null; save(); return delay(undefined, 300);
    },
    async resendVerification() { me(); return delay(undefined); },
    async verifyEmail(token) {
      if (token !== '123456') fail('Код неверный или истёк. Запросите новый.');
      const u = me(); u.emailVerified = true; save(); return delay(publicUser(u));
    },
    async completeOnboarding(input) { const u = me(); if (input.subjects.length > 12) fail('Можно выбрать не больше 12 предметов.'); (load().onboardingAnswers ??= {})[u.id] = input; u.onboarded = true; save(); return delay(publicUser(u)); },
    async updateMe(input) { const u = me(); Object.assign(u, input); save(); return delay(publicUser(u)); },
    async uploadMyPhoto(file) {
      const u = me();
      if (!file.type.startsWith('image/')) fail('Нужна картинка: JPG, PNG или WebP.');
      file = await optimizeImage(file);
      u.photo = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(typeof r.result === 'string' ? r.result : ''); r.onerror = () => reject(new ApiError('Не удалось прочитать файл')); r.readAsDataURL(file); });
      save();
      return delay(publicUser(u), 300);
    },
    async changePassword(input) {
      const u = me();
      if (passwordTooLong(input.current) || passwordTooLong(input.password)) fail(passwordLengthMessage);
      if (!input.password) fail('Введите пароль');
      const previous = u.password;
      if (!(await matches(previous, input.current))) fail('Текущий пароль указан неверно');
      const encoded = await verifier(input.password);
      if (u.password !== previous || me().id !== u.id) fail('Данные изменились. Повторите попытку.');
      u.password = encoded; save();
      return delay(undefined);
    },

    async exportBasicAccount(password) {
      const u = me();
      if (!(await matches(u.password, password))) fail('Текущий пароль указан неверно');
      const { name, email, role, timezone, emailVerified, onboarded } = u;
      const s = load();
      const receipt = s.signupReceipts?.[u.id];
      return delay({
        schemaVersion: 1,
        account: { name, email, role, timezone, emailVerified, onboarded, registeredAt: receipt?.registeredAt ?? null },
        onboarding: s.onboardingAnswers?.[u.id] ?? {},
        favoriteTutorIds: [...(s.favoriteTutorIds?.[u.id] ?? [])],
        signupTerms: receipt ? { version: receipt.version, acceptedAt: receipt.acceptedAt } : null,
      });
    },
    async getAccountDeletionRequest() {
      const u = me();
      if (u.role === 'admin') fail('Операция недоступна для этой роли', 403, 'role');
      const requestId = load().deletionRequests?.[u.id];
      return delay(requestId ? { requestId, status: 'pending' } : null);
    },
    async requestAccountDeletion(password) {
      const u = me();
      if (!(await matches(u.password, password))) fail('Текущий пароль указан неверно');
      const requests = load().deletionRequests ??= {};
      const requestId = requests[u.id] ??= nextId('DEMO-D');
      save();
      return delay({ requestId, status: 'pending' });
    },

    async listTutors(filter) {
      if (filter.readyNow) syncReadyFromStorage();
      const subjects = filter.subjects ?? (filter.subject ? [filter.subject] : []);
      const s = load();
      const query = filter.query ? norm(filter.query).trim().replace(/\s+/gu, ' ') : '';
      const tokens = [...new Set(query.split(' ').filter(Boolean))];
      if (tokens.length > 12) fail('Введите не больше 12 слов для поиска');
      const topicLabels = query ? new Map((await studyApi.list()).map((topic) =>
        [studyTopicKey(topic), norm(`${topic.subject} ${topic.title}`)])) : new Map<string, string>();
      const searchable = (t: Tutor) => [
        norm([t.name, t.headline, t.cardSubjects, ...t.helpTopics, t.intro].join(' ')),
        ...(s.profiles[t.id]?.studyTopicKeys ?? []).map((key) => topicLabels.get(key) ?? ''),
      ];
      let items = s.tutors.filter(visibleInDemo)
        .filter((t) => !subjects.length || subjects.some((subject) => t.helpTopics.includes(subject) || t.subjects.some((x) => subject.startsWith(x))))
        .filter((t) => filter.priceMax == null || t.studentPrice <= filter.priceMax)
        .filter((t) => filter.priceMin == null || t.studentPrice >= filter.priceMin)
        .filter((t) => !filter.readyNow || readyUntil(t.id))
        .filter((t) => !filter.hasIntro || t.introMinutes > 0)
        .filter((t) => !query || tokens.every((token) => searchable(t).some((text) => text.includes(token))));
      if (filter.sort === 'price_asc') items = [...items].sort((a, b) => a.studentPrice - b.studentPrice);
      if (filter.sort === 'price_desc') items = [...items].sort((a, b) => b.studentPrice - a.studentPrice);
      if (query && filter.sort !== 'price_asc' && filter.sort !== 'price_desc') {
        const rank = (t: Tutor) => searchable(t).some((v) => v.includes(query)) ? 0 : 1;
        items = [...items].sort((a, b) => rank(a) - rank(b));
      }
      const total = items.length;
      const start = filter.cursor ? Number(filter.cursor) : 0;
      const limit = filter.limit ?? 8;
      items = items.slice(start, start + limit);
      return delay({ items, total, nextCursor: start + limit < total ? String(start + limit) : null });
    },
    async getTutor(id) { const t = load().tutors.find((x) => x.id === id && visibleInDemo(x)); if (!t) fail('Анкета не найдена', 404); return delay(t as Tutor); },
    async getTutorSlots(id, from, days, durationMin = 60) { const t = load().tutors.find((x) => x.id === id && visibleInDemo(x)); if (!t) fail('Анкета не найдена', 404); return delay(slotsFor(t as Tutor, new Date(from).getTime(), days, durationMin)); },
    async getTutorReviews(id) { return delay(load().reviews.filter((r) => r.tutorId === id && r.status === 'published')); },

    async createBooking(input) {
      const s = load(); const u = me();
      expireDemoLessons(s);
      if (u.role !== 'student') fail('Записываться могут только ученики');
      const { idempotencyKey, ...payload } = input;
      const fingerprint = JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))));
      const retries = s.bookingRetries?.[u.id];
      const replay = idempotencyKey && retries && Object.hasOwn(retries, idempotencyKey) ? retries[idempotencyKey] : undefined;
      if (replay) {
        if (replay.fingerprint !== fingerprint) fail('Этот ключ записи уже использован для другого запроса', 409, 'idempotency_conflict');
        const original = s.lessons.find((item) => item.id === replay.lessonId);
        if (original) return delay(viewOf(original));
      }
      const t = s.tutors.find((x) => x.id === input.tutorId && visibleInDemo(x)); if (!t) fail('Анкета не найдена', 404);
      const tutor = t as Tutor;
      const slot = slotsFor(tutor, new Date(input.start).getTime(), 1, input.kind === 'intro' ? tutor.introMinutes : input.durationMin).find((x) => x.start === input.start);
      if (!slot?.available) fail('Это время уже занято. Выберите другое.', 409, 'slot_taken');
      if (input.kind === 'intro') {
        if (!tutor.introMinutes) fail('У этого репетитора нет бесплатного знакомства');
        if (s.lessons.some((l) => l.kind === 'intro' && l.tutorId === tutor.id && l.studentId === u.id && !['declined', 'expired', 'cancelled'].includes(l.status)))
          fail('Бесплатное знакомство с этим репетитором уже было');
      }
      const startMs = new Date(input.start).getTime();
      const response = input.requestId ? s.responses.find((r) => r.requestId === input.requestId && r.tutorId === tutor.id && (r.status === 'sent' || r.status === 'accepted')) : undefined;
      const request = input.requestId ? s.requests.find((r) => r.id === input.requestId && r.studentId === u.id && r.status === 'open' && Date.parse(r.expiresAt) > Date.now()) : undefined;
      if (!tutor.subjects.includes(input.subject)) fail('Выберите предмет из анкеты репетитора');
      if (input.requestId && (!response || !request || input.kind === 'intro')) fail('Отклик больше недоступен', 409);
      if (request && !request.customSubject && !(request.subjects?.length ? request.subjects : [request.subject]).some((sub) => sub.startsWith(input.subject))) fail('Выберите предмет из заявки');
      if (request && s.lessons.some((l) => s.lessonRequests?.[l.id] === request.id && l.status === 'pending')) fail('По этой заявке уже ждёт ответа другая запись. Можно написать другим репетиторам.', 409, 'booking_pending');
      const price = input.kind === 'intro' ? 0 : Math.round((response?.price ?? tutor.studentPrice) * input.durationMin / (response?.durationMin ?? 60));
      if (input.expectedPrice !== undefined && input.expectedPrice !== price) fail('Стоимость изменилась. Проверьте сумму и подтвердите запись ещё раз.', 409, 'price_changed');
      if (input.expectedPrice !== undefined && !input.allowOverlap &&
        studentLessonOverlap(s.lessons.filter((l) => l.studentId === u.id), input.start, input.kind === 'intro' ? tutor.introMinutes : input.durationMin))
        fail('На это время уже есть запись. Подтвердите совпадающее время или выберите другое.', 409, 'student_overlap');
      const instant = !request;
      const lesson: Lesson = {
        id: nextId('l'), kind: input.kind, tutorId: tutor.id, tutorName: tutor.name, tutorPhoto: tutor.photo, studentId: u.id, studentName: u.name, studentPhoto: u.photo ?? null,
        subject: input.subject, topic: input.topic?.trim() ?? "", start: input.start, durationMin: input.kind === 'intro' ? tutor.introMinutes : input.durationMin, status: instant ? 'confirmed' : 'pending',
        price, tutorPrice: input.kind === 'intro' ? 0 : Math.round((response ? Math.round(response.price / (1 + FEE)) : tutor.price) * input.durationMin / (response?.durationMin ?? 60)), payment: 'none',
        ...(!instant && { confirmBy: iso(Math.min(startMs - 2 * HOUR, Date.now() + DAY)) }), meetingUrl: null, moveProposal: null, reviewId: null, disputeId: null, seriesId: null,
      };
      s.lessons.push(lesson);
      if (idempotencyKey) {
        const all = (s.bookingRetries ??= {});
        const previous = all[u.id];
        all[u.id] = { ...previous, [idempotencyKey]: { lessonId: lesson.id, fingerprint } };
      }

      if (request) (s.lessonRequests ??= {})[lesson.id] = request.id;
      let c = s.conversations.find((x) => x.tutorId === tutor.id && x.studentId === u.id);
      if (!c) { c = { id: nextId('c'), peerName: tutor.name, peerPhoto: tutor.photo, peerRole: 'tutor', lastMessage: '', updatedAt: iso(Date.now()), unread: 0, tutorId: tutor.id, studentId: u.id }; s.conversations.unshift(c); }
      const label = lesson.kind === 'intro' ? 'бесплатное знакомство' : 'урок';
      const when = noticeWhen(lesson.start);
      const text = instant ? `Запись подтверждена: ${label}, ${when}.` : `Новая запись: ${label}, ${u.name}`;
      systemMessage(tutor.id, u.id, text);
      const tuid = tutorUserId(tutor.id);
      if (tuid) notify(tuid, { kind: 'lesson', title: instant ? 'Запись подтверждена' : 'Новая запись', text: instant ? text : `Новая запись от ${u.name}. Подтвердите её.`, link: `/tutor/lessons/${lesson.id}` });
      save();
      return delay(viewOf(lesson), 500);
    },
    async listLessons(scope) {
      const u = me(); const now = Date.now();
      const s = load(); expireDemoLessons(s);
      const mine = s.lessons.filter((l) => (u.role === 'student' ? l.studentId === u.id : l.tutorId === u.tutorId));
      const active = (l: Lesson) => ['pending', 'confirmed'].includes(l.status) && new Date(l.start).getTime() + l.durationMin * 60_000 > now;
      const list = mine.filter((l) => (scope === 'upcoming' ? active(l) : !active(l)));
      list.sort((a, b) => (scope === 'upcoming' ? 1 : -1) * (new Date(a.start).getTime() - new Date(b.start).getTime()));
      return delay(list.map(viewOf));
    },
    async getLesson(id) { const l = findLesson(id); canSee(l); return delay(viewOf(l)); },
    async cancelLesson(id, reason) {
      const l = findLesson(id); canSee(l); const u = me();
      if (!['pending', 'confirmed'].includes(l.status)) fail('Этот урок уже нельзя отменить');
      l.status = 'cancelled'; l.cancelReason = reason; l.cancelledBy = u.role; l.cancelledAt = iso(Date.now()); l.moveProposal = null;
      systemMessage(l.tutorId, l.studentId, `Урок отменён: ${u.name}`);
      const other = u.role === 'student' ? tutorUserId(l.tutorId) : l.studentId;
      if (other) notify(other, { kind: 'lesson', title: 'Урок отменён', text: reason, link: u.role === 'student' ? `/tutor/lessons/${l.id}` : `/me/lessons/${l.id}` });
      save(); return delay(viewOf(l));
    },
    async proposeMove(id, start, allowOverlap) {
      const l = findLesson(id); canSee(l); const u = me();
      if (u.role === 'admin') fail('Нет доступа', 403);
      if (!['confirmed', 'pending'].includes(l.status) || Date.parse(l.start) <= Date.now()) fail('Перенести можно только предстоящий урок');
      const tutor = load().tutors.find((t) => t.id === l.tutorId) ?? fail('Анкета не найдена', 404);
      const slot = slotsFor(tutor, Date.parse(start), 1, l.durationMin).find((s) => Date.parse(s.start) === Date.parse(start));
      if (!slot?.available) fail('Это время недоступно. Выберите другое.', 409, 'slot_taken');
      if (u.role === 'student' && allowOverlap === false && studentLessonOverlap(load().lessons.filter((l) => l.studentId === u.id), start, l.durationMin, l.id))
        fail('На это время уже есть запись. Подтвердите совпадающее время или выберите другое.', 409, 'student_overlap');
      l.moveProposal = { start, by: u.role }; save(); return delay(viewOf(l));
    },
    async answerMove(id, accept, allowOverlap) {
      const l = findLesson(id); canSee(l); const u = me();
      if (!['confirmed', 'pending'].includes(l.status) || Date.parse(l.start) <= Date.now()) fail('Перенести можно только предстоящий урок');
      const proposal = l.moveProposal ?? fail('Нет предложения о переносе');
      if (proposal.by === u.role || u.role === 'admin') fail('Ответить на перенос может другая сторона', 403);
      if (accept) {
        const tutor = load().tutors.find((t) => t.id === l.tutorId) ?? fail('Анкета не найдена', 404);
        const slot = slotsFor(tutor, Date.parse(proposal.start), 1, l.durationMin).find((s) => Date.parse(s.start) === Date.parse(proposal.start));
        if (!slot?.available) {
          l.moveProposal = null; save();
          fail('Это время уже занято. Прежняя запись действует. Предложите другое время.', 409, 'slot_taken');
        }
        if (u.role === 'student' && allowOverlap === false && studentLessonOverlap(load().lessons.filter((l) => l.studentId === u.id), proposal.start, l.durationMin, l.id))
          fail('На это время уже есть запись. Подтвердите совпадающее время или выберите другое.', 409, 'student_overlap');
        l.start = proposal.start;
        if (l.status === 'pending') l.confirmBy = iso(Math.min(Date.parse(l.start) - 2 * HOUR, Date.now() + DAY));
      }
      l.moveProposal = null; save(); return delay(viewOf(l));
    },
    async confirmLesson(id) {
      const l = findLesson(id); canSee(l); const u = me();
      if (u.role !== 'tutor') fail('Подтверждает запись репетитор');
      if (l.status !== 'pending') fail('Запись уже обработана');
      l.status = 'confirmed';
      const s = load();
      const request = s.requests.find((r) => r.id === s.lessonRequests?.[l.id] && r.status === 'open');
      if (request) {
        request.status = 'booked';
        s.responses.filter((x) => x.requestId === request.id).forEach((x) => {
          if (x.tutorId === l.tutorId) x.status = 'accepted';
          else if (x.status === 'sent') x.status = 'closed';
        });
      }
      systemMessage(l.tutorId, l.studentId, l.kind === 'intro' ? 'Знакомство подтверждено' : 'Урок подтверждён');
      notify(l.studentId, { kind: 'lesson', title: 'Запись подтверждена', text: confirmedNotice(l), link: `/me/lessons/${l.id}` });
      save(); return delay(viewOf(l));
    },
    async declineLesson(id, reason) {
      const l = findLesson(id); canSee(l);
      if (me().role !== 'tutor') fail('Отклонить запись может репетитор', 403);
      if (l.status !== 'pending') fail('Запись уже обработана');
      l.status = 'declined'; l.declineReason = reason;
      notify(l.studentId, { kind: 'lesson', title: 'Запись отклонена', text: reason, link: `/me/lessons/${l.id}` });
      save(); return delay(viewOf(l));
    },
    async markLessonResult(id, result) {
      const l = findLesson(id); canSee(l);
      l.status = result === 'happened' ? 'completed' : result;
      save(); return delay(viewOf(l));
    },
    async reportProblem({ lessonId, reason, text }) {
      const l = findLesson(lessonId); canSee(l);
      if (Date.now() - new Date(l.start).getTime() > DAY + l.durationMin * 60_000) fail('Сообщить о проблеме можно в течение 24 часов после окончания урока');
      const d: Dispute = { id: nextId('dp'), lessonId, reason, text, status: 'open', createdAt: iso(Date.now()), tutorReply: null, resolution: null };
      load().disputes.push(d); l.status = 'disputed'; l.disputeId = d.id;
      note(tutorUserId(l.tutorId), 'lesson', 'Ученик сообщил о проблеме', `Урок ${l.subject}: ${reason}. Ответьте, чтобы поддержка разобралась.`, `/tutor/disputes/${d.id}`);
      note(adminUserId(), 'lesson', 'Новый спор', `${l.studentName} и ${l.tutorName}: ${reason}`, `/admin/disputes`);
      save(); return delay(d);
    },
    async getDispute(id) { const d = load().disputes.find((x) => x.id === id); if (!d) fail('Спор не найден', 404); return delay(d as Dispute); },
    async replyDispute(id, text) { const d = load().disputes.find((x) => x.id === id); if (!d) fail('Спор не найден', 404); (d as Dispute).tutorReply = text; (d as Dispute).status = 'tutor_replied';
      const l = load().lessons.find((x) => x.id === (d as Dispute).lessonId);
      note(l?.studentId, 'lesson', 'Репетитор ответил по спору', 'Поддержка рассмотрит ответ и сообщит решение.', `/me/disputes/${id}`);
      note(adminUserId(), 'lesson', 'Репетитор ответил по спору', l ? `${l.studentName} и ${l.tutorName}` : '', `/admin/disputes`);
      save(); return delay(d as Dispute); },

    async createReview(lessonId, rating, text) {
      const l = findLesson(lessonId); const u = me();
      if (l.studentId !== u.id) fail('Отзыв оставляет ученик');
      if (l.status !== 'completed' || l.kind !== 'regular') fail('Отзыв можно оставить после проведённого урока');
      if (l.reviewId) fail('Отзыв уже оставлен');
      const r: Review = { id: nextId('rv'), lessonId, tutorId: l.tutorId, authorName: u.name, authorNote: l.subject, rating, text: checkReview(rating, text), status: 'pending', createdAt: iso(Date.now()), reply: null, rejectionNote: null, revision: 1 };
      load().reviews.push(r); l.reviewId = r.id;
      note(adminUserId(), 'review', 'Отзыв ждёт проверки', `${u.name} о ${l.tutorName}, оценка ${rating}`, '/admin/reviews');
      save(); return delay(r);
    },
    async resubmitReview(lessonId, rating, text) {
      const lesson = findLesson(lessonId); const u = me();
      const entry = load().reviews.find((r) => r.lessonId === lessonId && lesson.studentId === u.id);
      if (!entry || u.role !== 'student') throw new ApiError('Отзыв не найден', 404);
      if (entry.status !== 'rejected') throw new ApiError('Редактировать можно только возвращённый на доработку отзыв', 409);
      entry.text = checkReview(rating, text);
      entry.rating = rating; entry.status = 'pending'; entry.rejectionNote = null;
      entry.revision = (entry.revision ?? 1) + 1;
      note(adminUserId(), 'review', 'Исправленный отзыв ждёт проверки', `${u.name} о ${lesson.tutorName}`, '/admin/reviews');
      save(); return delay(entry);
    },
    async getReview(id) {
      const state = load();
      const review = state.reviews.find((x) => x.id === id);
      const user = state.users.find((u) => u.id === state.sessionUserId);
      const owner = state.lessons.find((l) => l.id === review?.lessonId)?.studentId;
      if (!review || (review.status !== 'published' && user?.role !== 'admin' && (!user || owner !== user.id))) throw new ApiError('Отзыв не найден', 404);
      return delay(review);
    },
    async listMyReviews() { const u = me(); return delay(load().reviews.filter((r) => r.tutorId === u.tutorId && r.status === 'published')); },
    async replyReview(id, text) {
      const tutor = me();
      if (tutor.role !== 'tutor') fail('Отвечать может только репетитор', 403);
      const review = load().reviews.find((r) => r.id === id && r.tutorId === tutor.tutorId);
      if (!review) return fail('Отзыв не найден', 404);
      if (review.status !== 'published') fail('Отвечать можно на опубликованные отзывы');
      if (review.reply) fail('Вы уже ответили на этот отзыв', 409, 'reply_exists');
      const answer = text.trim();
      if (!answer) fail('Напишите ответ');
      if (hasContacts(answer)) fail(CONTACTS_MESSAGE);
      if (textLength(answer) > REVIEW_REPLY_LIMIT) fail(`Ответ слишком длинный. Максимум ${REVIEW_REPLY_LIMIT} символов.`);
      review.reply = answer;
      const lesson = load().lessons.find((item) => item.id === review.lessonId);
      note(lesson?.studentId, 'review', 'Репетитор ответил на отзыв', `${lesson?.tutorName ?? 'Репетитор'} ответил на ваш отзыв.`, publishedReviewPath(review.tutorId, review.id, true));
      save();
      return delay(review);
    },

    async listMyRequests() { const u = me(); return delay(load().requests.filter((r) => r.studentId === u.id).map(withExpiry)); },
    async createRequest(input) {
      const u = me();
      const custom = input.customSubject.trim();
      if (!input.subjects.length && !custom) fail('Выберите предмет или напишите свой');
      if (!input.description.trim()) fail('Опишите задачу');
      if (textLength(input.description) > REQUEST_DESCRIPTION_LIMIT) fail(`Описание задачи: не более ${REQUEST_DESCRIPTION_LIMIT} символов`);
      if (input.subjects.length + Number(Boolean(custom)) > 1 || input.subjects.some((x) => textLength(x) > 80)) fail('Выберите один предмет');
      if (textLength(custom) > 120 || textLength(input.goal) > 200 || textLength(input.level) > 120) fail('Сократите описание предмета, цели или уровня');
      if (input.schedule.length > 7 || input.schedule.some((x) => textLength(x) > 120)) fail('Укажите до 7 вариантов удобного времени');
      const { subjects, customSubject: _c, ...rest } = input;
      const r: StudyRequest = { ...rest, subject: [...subjects, ...(custom ? [custom] : [])].join(', '), subjects, customSubject: custom, id: nextId('r'), studentId: u.id, studentName: u.name, studentPhoto: u.photo ?? null, status: 'open', createdAt: iso(Date.now()), expiresAt: iso(Date.now() + 7 * DAY), responsesCount: 0 };
      rejectDuplicate(r);
      load().requests.unshift(r); save(); return delay(r, 400);
    },
    async getRequest(id) {
      const u = me(); const r = load().requests.find((x) => x.id === id);
      if (!r || (u.role === 'student' && r.studentId !== u.id)) fail('Заявка не найдена', 404);
      const item = withExpiry(r as StudyRequest);
      if (u.role !== 'student' || r!.studentId !== u.id) return delay(item);
      const db = load();
      const statuses = item.status === 'booked' ? ['confirmed','completed','disputed','no_show_student','no_show_tutor'] : ['pending'];
      const linked = db.lessons.find(l => db.lessonRequests?.[l.id] === id && l.studentId === u.id && statuses.includes(l.status));
      return delay({ ...item, linkedLesson: linked ? { id: linked.id, status: linked.status } : null });
    },
    async renewRequest(id) {
      const u = me();
      const r = load().requests.find(x => x.id === id && x.studentId === u.id);
      if (!r) throw new Error('Заявка не найдена');
      if (withExpiry(r).status !== 'expired') fail('Продлить можно только истёкшую заявку', 409);
      rejectDuplicate(r);
      r.expiresAt = iso(Date.now() + 7 * DAY);
      r.status = 'open';
      save();
      return delay(r);
    },
    async closeRequest(id) {
      const u = me(); const r = load().requests.find((x) => x.id === id);
      if (!r || r.studentId !== u.id) fail('Заявка не найдена', 404);
      if (withExpiry(r as StudyRequest).status !== 'open') fail('Заявка уже закрыта');
      (r as StudyRequest).status = 'closed'; save(); return delay(r as StudyRequest);
    },
    async listResponses(requestId) {
      const u = me(); const r = load().requests.find((x) => x.id === requestId);
      if (!r || r.studentId !== u.id) fail('Заявка не найдена', 404);
      return delay(load().responses.filter((x) => x.requestId === requestId));
    },
    async listOpenRequests(subject) {
      // лента только для вошедших; репетитор видит заявки по предметам своей анкеты; имя ученика сокращено
      const s = load(); const u = s.users.find((x) => x.id === s.sessionUserId);
      if (!u) throw new ApiError('Войдите, чтобы продолжить', 401);
      const mine = u.role === 'tutor' ? myTutor().subjects : null;
      const listOf = (r: StudyRequest) => (r.subjects?.length ? r.subjects : [r.subject]);
      const answered = mine ? new Set(s.responses.filter(x => x.tutorId === u.tutorId).map(x => x.requestId)) : null;
      // заявку со своим предметом видят все репетиторы, остальные — по предметам анкеты
      const fits = (r: StudyRequest) => !mine || Boolean(r.customSubject) || listOf(r).some((name) => mine.some((x) => name.startsWith(x)));
      return delay(s.requests.map(withExpiry).filter((r) => r.status === 'open' && fits(r) && (!subject || listOf(r).includes(subject))).map((r) => ({ ...r, studentName: r.studentName.split(' ')[0], ...(answered ? { respondedByMe: answered.has(r.id) } : {}) })));
    },
    async respondToRequest(requestId, input) {
      const t = myTutor(); const s = load();
      const r = s.requests.find((x) => x.id === requestId); if (!r) fail('Заявка не найдена', 404);
      if (!visibleInDemo(t)) fail('Покажите анкету, чтобы откликаться на заявки');
      if (withExpiry(r as StudyRequest).status !== 'open') fail('Заявка уже закрыта');
      if (!input.message.trim()) fail('Напишите ученику сообщение');
      if (textLength(input.message) > RESPONSE_MESSAGE_LIMIT) fail(`Сообщение ученику: не более ${RESPONSE_MESSAGE_LIMIT} символов`);
      if (input.slots.length > 6) fail('В отклике можно предложить до 6 вариантов времени');
      if (hasContacts(input.message)) fail(CONTACTS_MESSAGE);
      if (!Number.isInteger(input.price) || input.price < 300) fail('Укажите цену от 300 ₽');
      if (s.responses.some((x) => x.requestId === requestId && x.tutorId === t.id)) fail('Вы уже откликнулись на эту заявку');
      if (r?.strictBudget && r.budgetMax && studentPriceOf(input.price) > r.budgetMax) fail('Цена выше строгого бюджета ученика');
      const durationMin = input.durationMin ?? LESSON_MINUTES;
      const allowedDurations = s.profiles[t.id]?.durations ?? t.durations ?? [LESSON_MINUTES];
      if (!allowedDurations.includes(durationMin)) fail('Выберите длительность из анкеты');
      if (r?.strictBudget && r.budgetDurationMin && durationMin !== r.budgetDurationMin) fail('Длительность не соответствует строгому бюджету ученика');
      const resp: RequestResponse = { durationMin, id: nextId('rr'), requestId, tutorId: t.id, tutorName: t.name, tutorPhoto: t.photo, tutorRating: t.rating, price: studentPriceOf(input.price), message: input.message, slots: input.slots, status: 'sent', createdAt: iso(Date.now()) };
      s.responses.push(resp); (r as StudyRequest).responsesCount += 1;
      notify((r as StudyRequest).studentId, { kind: 'request', title: 'Новый отклик на заявку', text: `Отклик от ${t.name}`, link: `/me/requests/${requestId}` });
      save(); return delay(resp);
    },
    async acceptResponse(requestId, responseId) {
      const u = me(); const s = load();
      if (u.role !== 'student') throw new ApiError('Нужен аккаунт ученика', 403);
      const item = s.requests.find((r) => r.id === requestId && r.studentId === u.id);
      if (!item) throw new ApiError('Заявка не найдена', 404);
      const reply = s.responses.find((r) => r.requestId === requestId && r.id === responseId);
      if (!reply) throw new ApiError('Отклик не найден', 404);
      if (reply.status !== 'accepted' && (reply.status !== 'sent' || !['open', 'paused', 'expired'].includes(withExpiry(item).status))) fail('Отклик больше недоступен', 409);
      if (reply.status === 'sent' && !s.tutors.some(t => t.id === reply.tutorId && t.status === 'published')) throw new ApiError('Анкета не найдена', 404);
      const chat = openStudentConversation(reply.tutorId, true);
      if (reply.status === 'sent') {
        reply.status = 'accepted';
        note(tutorUserId(reply.tutorId), 'request', 'Отклик принят', 'Ученик выбрал ваш отклик. Можно обсудить занятие в чате.', `/tutor/chats/${chat.id}`);
      }
      save(); return delay(peerView(chat));
    },
    async listMyResponses() {
      const t = myTutor(); const s = load();
      return delay(s.responses.filter((x) => x.tutorId === t.id).map((x) => ({ ...x, request: s.requests.find((r) => r.id === x.requestId) as StudyRequest })));
    },

    async listConversations() {
      const u = me(); const s = load();
      const requestOwners = new Map(s.requests.map((r) => [r.id, r.studentId]));
      const acceptedStudents = new Set(s.responses.filter((r) => r.status === 'accepted' && r.tutorId === u.tutorId).map((r) => requestOwners.get(r.requestId)));
      const withMessages = new Set(s.messages.map((m) => m.conversationId));
      const contactedChats = new Set(s.contactedChats ?? []);
      return delay(s.conversations.filter((c) => u.role === 'student'
        ? c.studentId === u.id
        : c.tutorId === u.tutorId && (withMessages.has(c.id) || contactedChats.has(c.id) || acceptedStudents.has(c.studentId)))
        .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map(peerView));
    },
    async openConversation(tutorId) {
      const chat = openStudentConversation(tutorId);
      save(); return delay(peerView(chat));
    },
    async getConversation(id) { return delay(peerView(myConversation(id))); },
    async markConversationRead(id, throughMessageId) {
      const s = load(); const c = myConversation(id); const uid = me().id; c.unread = 0;
      const anchor = s.messages.find((m) => m.id === throughMessageId && m.conversationId === id);
      if (throughMessageId && !anchor) throw new ApiError('Сообщение не найдено', 404);
      const until = anchor?.at;
      for (const m of s.messages.filter((m) => m.conversationId === id)) if (m.authorId !== uid && (!until || m.at <= until)) m.read = true;
      save(); return delay(undefined);
    },
    async listMessages(id, page) {
      const s = load(); myConversation(id); const uid = me().id;
      const list = s.messages.filter((m) => m.conversationId === id).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
      const end = page?.before ? list.findIndex((m) => m.id === page.before) : list.length;
      if (end < 0) throw new ApiError('Сообщение не найдено', 404);
      return delay(list.slice(Math.max(0, end - (page?.limit ?? 100)), end).map((m) => ({ ...m, read: m.authorId === uid ? Boolean(m.read) : true })));
    },
    async sendMessage(id, text, clientRequestId) {
      const u = me(); const s = load();
      const c = myConversation(id);
      if (c.blocked) fail('Диалог заблокирован: писать в него нельзя');
      if (!text.trim()) fail('Напишите сообщение');
      if (textLength(text) > CHAT_MESSAGE_LIMIT) fail('Сообщение слишком длинное');
      if (hasContacts(text)) fail(CONTACTS_MESSAGE);
      if (clientRequestId) {
        const previous = s.messages.find((m) => m.conversationId === id && m.authorId === u.id && s.messageRequestIds?.[m.id] === clientRequestId);
        if (previous) {
          if (previous.text !== text.trim()) fail('Этот идентификатор уже использован для другого сообщения', 409, 'idempotency_conflict');
          return delay(previous);
        }
      }
      const m: Message = { id: nextId('m'), conversationId: id, authorId: u.id, kind: 'text', text: text.trim(), at: iso(Date.now()), read: false };
      if (clientRequestId) (s.messageRequestIds ??= {})[m.id] = clientRequestId;
      s.messages.push(m); (c as Conversation).lastMessage = m.text; (c as Conversation).updatedAt = m.at;
      afterChatSend(s, c, u.id, u.name, m.text);
      save();
      return delay(m, 150);
    },
    async sendPhoto(id, file, caption) {
      const u = me(); const s = load();
      const c = myConversation(id);
      if (c.blocked) fail('Диалог заблокирован: писать в него нельзя');
      if (!file.type.startsWith('image/')) fail('Нужна картинка: JPG, PNG или WebP.');
      const text = (caption ?? '').trim();
      if (textLength(text) > CHAT_MESSAGE_LIMIT) fail('Сообщение слишком длинное');
      if (text && hasContacts(text)) fail(CONTACTS_MESSAGE);
      file = await optimizeImage(file);
      const imageUrl = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(typeof r.result === 'string' ? r.result : ''); r.onerror = () => reject(new ApiError('Не удалось прочитать файл')); r.readAsDataURL(file); });
      const m: Message = { id: nextId('m'), conversationId: id, authorId: u.id, kind: 'photo', text, at: iso(Date.now()), read: false, imageUrl };
      s.messages.push(m); (c as Conversation).lastMessage = text || 'Фото'; (c as Conversation).updatedAt = m.at;
      afterChatSend(s, c, u.id, u.name, m.text || 'Фото');
      save();
      return delay(m, 200);
    },
    async deleteMessage(id, messageId) {
      const s = load(); const c = myConversation(id); const uid = me().id;
      const m = s.messages.find((x) => x.id === messageId && x.conversationId === id);
      if (!m || m.authorId !== uid || m.kind === 'event') fail('Можно удалить только своё сообщение');
      s.messages = s.messages.filter((x) => x.id !== messageId);
      if (s.messageRequestIds) delete s.messageRequestIds[messageId];
      const target = chatRecipient(c, uid);
      if (target && s.messages.every((x) => x.conversationId !== id || !x.authorId || x.authorId === target.id || x.read !== false)) {
        for (const n of s.notifications) if (n.userId === target.id && n.kind === 'message' && n.title === 'Новое сообщение' && n.link === target.link) n.read = true;
      }
      const last = s.messages.filter((x) => x.conversationId === id).at(-1);
      (c as Conversation).lastMessage = last ? (last.text || 'Фото') : '';
      save(); return delay(undefined);
    },
    async reportConversation(id, reason, block, clientRequestId) {
      const c = myConversation(id); const s = load(); const user = me();
      if (user.role === 'admin') fail('Диалог не найден', 404);
      const message = reason.trim();
      if (!message || Array.from(message).length > 300) fail('Опишите причину жалобы: до 300 символов');
      if (clientRequestId !== undefined) {
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clientRequestId)) fail('Некорректный идентификатор отправки');
        const prior = Object.entries(s.reportRequestIds ?? {}).find(([, v]) =>
          v.conversationId === id && v.reporterId === user.id && v.requestId === clientRequestId);
        const previous = prior && s.chatReports?.find(entry => entry.id === prior[0]);
        if (previous) {
          if (previous.reason !== message || previous.blocked !== block) fail('Этот идентификатор уже использован для другой жалобы', 409, 'idempotency_conflict');
          return delay({ id: previous.id, blocked: !!c.blocked });
        }
      }
      if (block) c.blocked = true;
      const ticket = nextId('cr');
      if (clientRequestId) (s.reportRequestIds ??= {})[ticket] = { conversationId: id, reporterId: user.id, requestId: clientRequestId };
      (s.chatReports ??= []).unshift({
        id: ticket, reason: message, blocked: block, studentName: s.users.find((u) => u.id === c.studentId)?.name ?? 'Ученик',
        tutorName: s.tutors.find((t) => t.id === c.tutorId)?.name ?? 'Репетитор', fromRole: user.role === 'tutor' ? 'tutor' : 'student',
        createdAt: iso(Date.now()), resolvedAt: null, reporterId: user.id, assigneeName: null, assigneeId: null, outcome: null,
      });
      note(adminUserId(), 'message', 'Жалоба на диалог', `Обращение № ${ticket}`, `/admin/chat-reports?id=${ticket}`);
      save(); return delay({ id: ticket, blocked: !!c.blocked });
    },

    async listPayments() { const u = me(); return delay(load().payments.filter((p) => p.userId === u.id)); },
    async listCards() { const u = me(); return delay(load().cards.filter((c) => c.userId === u.id)); },
    async addCard() { me(); return fail('Добавление карт отключено', 404); },
    async removeCard(id) {
      const u = me(); const s = load();
      const card = s.cards.find((c) => c.id === id && c.userId === u.id) ?? fail('Карта не найдена', 404);
      s.cards = s.cards.filter((c) => c !== card);
      if (card.primary) {
        const next = s.cards.find((c) => c.userId === u.id);
        if (next) next.primary = true;
      }
      save(); return delay(undefined);
    },
    async getPlacement() {
      const t = myTutor();
      const published = t.status === 'published';
      return delay({ mode: 'free' as const, visible: visibleInDemo(t), published, trialEndsAt: null, endsAt: null, mockPriceRub: null, lastOrder: null });
    },
    async getFinance() {
      const t = myTutor(); const ls = load().lessons.filter((l) => l.tutorId === t.id && l.tutorPrice > 0 && ['hold', 'captured', 'paid_out'].includes(l.payment));
      const entries = ls.map((l) => ({ id: l.id, title: `${l.studentName}, ${l.subject}`, amount: l.tutorPrice, status: (l.payment === 'paid_out' ? 'paid' : l.payment === 'hold' ? 'held' : 'pending') as 'paid' | 'held' | 'pending', at: l.start }));
      return delay({ available: 0, pending: 0, paidThisMonth: 0, entries, archiveOnly: true as const });
    },
    async getPayoutSettings() { const t = myTutor(); return delay(load().payouts[t.id] ?? NO_PAYOUT); },
    async savePayoutSettings() { myTutor(); return fail('Настройка выплат отключена', 404); },

    async listNotifications() { const u = me(); return delay(load().notifications.filter((n) => n.userId === u.id)); },
    async markNotificationRead(id) { const u = me(); const n = load().notifications.find((x) => x.id === id && x.userId === u.id); if (n) { n.read = true; save(); } return delay(undefined); },
    async markNotificationsRead() { const u = me(); load().notifications.forEach((n) => { if (n.userId === u.id) n.read = true; }); save(); return delay(undefined); },

    async getMyProfile() { const t = myTutor(); return delay(load().profiles[t.id] ?? profileOf(t)); },
    async setTutorPaused(paused) {
      const t = myTutor(); const s = load();
      const p = s.profiles[t.id] ??= profileOf(t);
      p.ownerPaused = paused;
      save();
      return delay({ paused, visible: visibleInDemo(t) });
    },
    async saveMyProfile(patch) {
      const t = myTutor(); const s = load();
      const previous = s.profiles[t.id] ?? profileOf(t);
      const p = { ...previous, ...patch, status: previous.status, moderationPending: previous.moderationPending, moderationNote: previous.moderationNote, slug: t.id };
      const requestedTopics = p.studyTopicKeys ?? [];
      if (requestedTopics.length > STUDY_TOPIC_LIMIT) fail('Можно выбрать до 20 тем');
      if (requestedTopics.length > 0) {
        const { examples } = await import('./study-examples');
        const eligible = new Set(studyTopicsForSubjects(examples, p.subjects).map(studyTopicKey));
        if (patch.studyTopicKeys?.some((key) => !eligible.has(key))) fail('Выберите опубликованные темы по своим предметам');
        p.studyTopicKeys = [...new Set(requestedTopics)].filter((key) => eligible.has(key));
      } else {
        p.studyTopicKeys = [];
      }
      const fields = ['name', 'headline', 'about', 'approach', 'experience', 'education', 'subjects', 'photo'] as const;
      const changed = fields.some((field) => JSON.stringify(previous[field]) !== JSON.stringify(p[field]));
      if (p.status !== 'draft' && changed) {
        const queue = (s.profileReview ??= {});
        queue[t.id] = { ...queue[t.id], submittedAt: iso(Date.now()) };
        if (p.status !== 'hidden') {
          p.moderationPending = t.moderationPending = true;
          note(adminUserId(), 'system', 'Анкета обновлена', p.name, '/admin/profiles');
        }
      }
      s.profiles[t.id] = p;
      Object.assign(t, { name: p.name, headline: p.headline, intro: p.about, approach: p.approach, price: p.price, studentPrice: studentPriceOf(p.price), introMinutes: p.introMinutes, achievements: p.education, experience: p.experience, subjects: p.subjects, cardSubjects: p.subjects.join(' / '), helpTopics: p.subjects, photo: p.photo ?? '', photoSrcSet: undefined });
      save(); return delay(p);
    },
    async submitMyProfile() {
      const t = myTutor(); const s = load(); const p = s.profiles[t.id] ?? profileOf(t);
      if (!p.name.trim() || !p.about.trim() || !p.subjects.length || !p.price) fail('Заполните имя, описание, предметы и цену');
      if (!(s.weeks[t.id] ?? DEFAULT_WEEK).days.some((d) => d.intervals.length)) fail('Откройте хотя бы одно время для записи в расписании');
      if (t.status === 'draft' || t.status === 'hidden') {
        const queue = (s.profileReview ??= {});
        const previous = queue[t.id];
        if (t.status === 'hidden' && previous?.reviewedAt && previous.submittedAt <= previous.reviewedAt) {
          fail('Сначала внесите изменения в анкету по замечанию модератора.');
        }
        const resubmission = t.status === 'hidden';
        p.status = t.status = resubmission ? 'review' : 'published';
        p.moderationPending = t.moderationPending = true;
        if (!resubmission) p.moderationNote = null;
        queue[t.id] = { ...previous, submittedAt: iso(Date.now()) };
        note(adminUserId(), 'system', resubmission ? 'Анкета повторно на проверке' : 'Новая анкета ждёт проверки', p.name, '/admin/profiles');
      }
      s.profiles[t.id] = p;
      const u = me(); u.onboarded = true;
      save(); return delay(p, 500);
    },
    async uploadPhoto(file) {
      myTutor();
      if (!file.type.startsWith('image/')) fail('Нужна картинка: JPG, PNG или WebP.');
      file = await optimizeImage(file);
      const url = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(typeof r.result === 'string' ? r.result : ''); r.onerror = () => reject(new ApiError('Не удалось прочитать файл')); r.readAsDataURL(file); });
      return delay({ url }, 400);
    },
    async getWeek() { const t = myTutor(); return delay(load().weeks[t.id] ?? EMPTY_WEEK); },
    async saveWeek(week) { const t = myTutor(); const s = load(); s.weeks[t.id] = week; save(); return delay(week); },
    async listExceptions() { const t = myTutor(); return delay(load().exceptions[t.id] ?? []); },
    async saveException(item) { const t = myTutor(); const s = load(); s.exceptions[t.id] = [...(s.exceptions[t.id] ?? []).filter((x) => x.date !== item.date), item].sort((a, b) => a.date.localeCompare(b.date)); save(); return delay(s.exceptions[t.id]); },
    async deleteException(date) { const t = myTutor(); const s = load(); s.exceptions[t.id] = (s.exceptions[t.id] ?? []).filter((x) => x.date !== date); save(); return delay(s.exceptions[t.id]); },
    async listDocuments() { const t = myTutor(); return delay(load().documents[t.id] ?? []); },
    async removeDocument(id) {
      const t = myTutor(); const s = load();
      if (!(s.documents[t.id] ?? []).some((doc) => doc.id === id)) fail('Документ не найден', 404);
      s.documents[t.id] = s.documents[t.id].filter((doc) => doc.id !== id);
      t.documentsVerified = s.documents[t.id].some((doc) => doc.status === 'approved');
      save(); return delay(undefined);
    },
    async replaceDocument(id, file) {
      const t = myTutor();
      const doc = load().documents[t.id]?.find((x) => x.id === id);
      if (!doc) throw new ApiError('Документ не найден', 404);
      if (doc.status !== 'rejected') throw new ApiError('Заменить можно только отклонённый документ', 409);
      if (file.size > 10_000_000) throw new ApiError('Файл больше 10 МБ', 413, 'upload_too_large');
      if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) fail('Подойдут PDF и изображения');
      doc.status = 'checking';
      doc.revision = (doc.revision ?? 1) + 1;
      doc.rejectionReason = doc.rejectionComment = null;
      save(); return delay(doc);
    },
    async uploadDocument(title, file) {
      const t = myTutor(); const s = load(); const documents = s.documents[t.id] ?? [];
      if (!title.trim() || title.length > 200) fail('Укажите название документа до 200 символов');
      if (documents.length >= 20) throw new ApiError('Можно загрузить до 20 документов', 409, 'document_limit');
      if (file.size > 10_000_000) throw new ApiError('Файл больше 10 МБ', 413, 'upload_too_large');
      if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) fail('Подойдут PDF и изображения');
      const d: TutorDocument = { id: nextId('d'), revision: 1, title: title.trim(), status: 'checking' };
      s.documents[t.id] = [...documents, d]; save(); return delay(d, 600);
    },
    async listMyStudents() {
      const t = myTutor(); const byStudent = new Map<string, Lesson[]>();
      load().lessons.filter((l) => l.tutorId === t.id).forEach((l) => byStudent.set(l.studentId, [...(byStudent.get(l.studentId) ?? []), l]));
      return delay([...byStudent.entries()].map(([id, ls]) => ({ id, name: ls[0].studentName, note: ls[0].subject, lessonsCount: ls.filter((l) => l.status === 'completed').length, nextLesson: ls.filter((l) => new Date(l.start).getTime() > Date.now() && ['pending', 'confirmed'].includes(l.status)).map((l) => l.start).sort()[0] ?? null })));
    },
    async getLessonRecord(lessonId) {
      const { lesson, isStudent } = lessonFor(lessonId); const r = recordOf(lesson.id);
      if (!r || (!r.covered && !(r.plan && (r.planShared || !isStudent)))) return delay(null);
      return delay(recordView(r, isStudent ? 'student' : 'tutor'));
    },
    async saveLessonRecord(lessonId, input) {
      const { lesson, isTutor } = lessonFor(lessonId); if (!isTutor) fail('Итог занятия заполняет его репетитор', 403);
      if (lesson.status !== 'completed') fail('Итог можно записать после завершённого занятия');
      const covered = need(input.covered, LONG, true); const store = learningOf();
      let r = recordOf(lessonId); if (!r) { r = blankRecord(lesson); store.records.push(r); }
      r.covered = covered; r.difficulties = need(input.difficulties); r.nextTask = need(input.nextTask);
      if (r.nextTask && r.taskStatus === 'none') r.taskStatus = 'assigned'; else if (!r.nextTask) { r.taskStatus = 'none'; r.studentAnswer = ''; r.tutorFeedback = ''; }
      r.updatedAt = iso(Date.now()); notify(lesson.studentId, { kind: 'lesson', title: 'Итог занятия готов', text: `${lesson.tutorName}: что разобрали и следующее задание`, link: `/me/lessons/${lesson.id}` }); save();
      return delay(recordView(r, 'tutor'));
    },
    async answerLessonTask(lessonId, text) {
      const { lesson, isStudent } = lessonFor(lessonId); const r = recordOf(lessonId);
      if (!isStudent || !r || !r.nextTask) fail('Для этого занятия нет задания');
      const rec = r as NonNullable<typeof r>;
      if (!['assigned', 'revision', 'submitted'].includes(rec.taskStatus)) fail('Задание уже проверено');
      rec.studentAnswer = need(text, LONG, true); rec.taskStatus = 'submitted'; rec.updatedAt = iso(Date.now());
      const tutorUser = load().users.find((x) => x.tutorId === lesson.tutorId); if (tutorUser) notify(tutorUser.id, { kind: 'lesson', title: 'Ученик ответил на задание', text: `${lesson.studentName}: ${lesson.subject}`, link: `/tutor/lessons/${lesson.id}` });
      save(); return delay(recordView(rec, 'student'));
    },
    async reviewLessonTask(lessonId, accept, feedback) {
      const { lesson, isTutor } = lessonFor(lessonId); const r = recordOf(lessonId);
      if (!isTutor || !r || r.taskStatus !== 'submitted') fail('Нет ответа ученика для проверки');
      const rec = r as NonNullable<typeof r>; rec.tutorFeedback = need(feedback, LONG, !accept); rec.taskStatus = accept ? 'checked' : 'revision'; rec.updatedAt = iso(Date.now());
      notify(lesson.studentId, { kind: 'lesson', title: accept ? 'Задание проверено' : 'Задание нужно доработать', text: `${lesson.tutorName}: ${lesson.subject}`, link: `/me/lessons/${lesson.id}` }); save();
      return delay(recordView(rec, 'tutor'));
    },
    async saveLessonPlan(lessonId, text, share) {
      const { lesson, isTutor } = lessonFor(lessonId);
      if (!isTutor || !['confirmed', 'completed'].includes(lesson.status)) fail('План можно сохранить для подтверждённого или завершённого занятия');
      const plan = need(text, LONG, true); const store = learningOf();
      let r = recordOf(lessonId); if (!r) { r = blankRecord(lesson); store.records.push(r); }
      r.plan = plan; r.planShared = share; r.updatedAt = iso(Date.now());
      if (share) notify(lesson.studentId, { kind: 'lesson', title: 'План занятия', text: `${lesson.tutorName} подготовил план занятия`, link: `/me/lessons/${lesson.id}` });
      save(); return delay(recordView(r, 'tutor'));
    },
    async listStudyResults() {
      const user = me();
      if (user.role !== 'student') fail('Раздел для учеников', 403);
      return delay(load().studyResults?.[user.id] ?? []);
    },
    async checkStudyResult(subjectKey, slug, answers, _revision, bundled = false) {
      const user = me();
      if (user.role !== 'student') fail('Раздел для учеников', 403);
      const topic = await studyApi.topic(subjectKey, slug);
      if (!topic.quiz.length || answers.length !== topic.quiz.length || answers.some((a, i) =>
        !Number.isInteger(a) || a < 0 || a >= topic.quiz[i].options.length)) fail('Выберите один вариант для каждого вопроса.');
      const result = { subjectKey, slug, ...(bundled ? { bundled: true } : {}), subject: topic.subject, title: topic.title,
        score: topic.quiz.filter((q, i) => q.correct === answers[i]).length, total: topic.quiz.length, checkedAt: iso(Date.now()) };
      const store = load().studyResults ??= {};
      store[user.id] = [result, ...(store[user.id] ?? []).filter((r) => r.subjectKey !== subjectKey || r.slug !== slug || Boolean(r.bundled) !== bundled)];
      save();
      return delay(result);
    },
    async getLearningHistory(subject) {
      const records = myRecords();
      return delay({ subjects: [...new Set(records.map((r) => r.subject))].sort(), items: records.filter((r) => !subject || r.subject === subject).map((r) => recordView(r, 'student')) });
    },
    async getLearningSummary() {
      const u = me(); const records = myRecords();
      const done = load().lessons.filter((l) => l.studentId === u.id && l.status === 'completed' && l.kind === 'regular');
      const by = new Map<string, { subject: string; lessons: number; topics: string[] }>();
      for (const l of done) { const e = by.get(l.subject) ?? { subject: l.subject, lessons: 0, topics: [] }; e.lessons += 1; by.set(l.subject, e); }
      for (const r of records) { const e = by.get(r.subject) ?? { subject: r.subject, lessons: 0, topics: [] }; const topic = r.covered.split('\n')[0].slice(0, 120); if (topic && e.topics.length < 3) e.topics.push(topic); by.set(r.subject, e); }
      const tasks = { assigned: 0, submitted: 0, checked: 0, revision: 0 };
      for (const r of records) if (r.taskStatus in tasks) tasks[r.taskStatus as keyof typeof tasks] += 1;
      const summary: LearningSummary = { completedLessons: done.length, bySubject: [...by.values()].sort((a, b) => b.lessons - a.lessons), tasks,
        openTasks: records.filter((r) => r.taskStatus === 'assigned' || r.taskStatus === 'revision').slice(0, 5).map((r) => ({ lessonId: r.lessonId, subject: r.subject, nextTask: r.nextTask.slice(0, 200), status: r.taskStatus })),
        difficulties: records.filter((r) => r.difficulties).slice(0, 3).map((r) => r.difficulties.slice(0, 160)) };
      return delay(summary);
    },
    async listHistoryShares() { const u = me(); return delay(learningOf().shares.filter((x) => x.studentId === u.id && !x.revoked).map(shareView)); },
    async shareHistory(tutorId, recordIds) {
      const u = me(); const tutor = load().tutors.find((t) => t.id === tutorId && visibleInDemo(t)); if (!tutor) fail('Репетитор не найден', 404);
      const own = myRecords().filter((r) => recordIds.includes(r.id));
      if (!recordIds.length) fail('Выберите записи, которые хотите передать'); if (own.length !== new Set(recordIds).size) fail('Некоторые записи не найдены');
      const store = learningOf(); let share = store.shares.find((x) => x.studentId === u.id && x.tutorId === tutorId && !x.revoked);
      if (!share) { share = { id: nextId('hs'), studentId: u.id, tutorId, tutorName: (tutor as Tutor).name, tutorPhoto: (tutor as Tutor).photo, recordIds: [], createdAt: iso(Date.now()) }; store.shares.push(share); }
      share.recordIds = [...new Set([...share.recordIds, ...own.map((r) => r.id)])];
      const tutorUser = load().users.find((x) => x.tutorId === tutorId); if (tutorUser) notify(tutorUser.id, { kind: 'lesson', title: 'Ученик поделился историей занятий', text: u.name, link: '/tutor/history' });
      save(); return delay(shareView(share), 300);
    },
    async revokeHistoryShare(id) { const u = me(); const x = learningOf().shares.find((s) => s.id === id && s.studentId === u.id && !s.revoked); if (!x) fail('Доступ не найден', 404); (x as NonNullable<typeof x>).revoked = true; save(); return delay(undefined); },
    async listSharedHistory() {
      const u = me(); if (u.role !== 'tutor' || !u.tutorId) fail('Раздел для репетиторов', 403); const store = learningOf();
      const result: SharedStudentHistory[] = store.shares.filter((x) => x.tutorId === u.tutorId && !x.revoked).map((x) => ({
        shareId: x.id, studentId: x.studentId, studentName: load().users.find((y) => y.id === x.studentId)?.name ?? 'Ученик', sharedAt: x.createdAt,
        records: store.records.filter((r) => x.recordIds.includes(r.id)).sort((a, b) => b.lessonStart.localeCompare(a.lessonStart)).map((r) => ({ id: r.id, subject: r.subject, lessonStart: r.lessonStart, tutorName: r.tutorName, covered: r.covered, difficulties: r.difficulties, nextTask: r.nextTask, taskStatus: r.taskStatus })) }));
      return delay(result);
    },
    async getReady() { const t = myTutor(); syncReadyFromStorage(); return delay({ until: readyUntil(t.id) }); },
    async setReady(minutes) { const t = myTutor(); if (!visibleInDemo(t)) fail('Анкета пока не видна ученикам'); if (![30, 60, 120].includes(minutes)) fail('Выберите срок: 30, 60 или 120 минут'); const until = iso(Date.now() + minutes * 60_000); learningOf().ready[t.id] = until; save(); return delay({ until }); },
    async clearReady() { const t = myTutor(); delete learningOf().ready[t.id]; save(); return delay({ until: null }); },
    async listReadyTutors() { syncReadyFromStorage(); return delay(load().tutors.filter((t) => visibleInDemo(t) && readyUntil(t.id)).map((t): ReadyTutor => ({ tutor: t as Tutor, until: readyUntil(t.id)! })).sort((a, b) => a.until.localeCompare(b.until))); },
    async listMyMaterials() { const t = myTutor(); return delay(learningOf().materials[t.id] ?? []); },
    async addMaterial(input, key) {
      if (me().role !== 'tutor') fail('Раздел для репетиторов',403);
      const t = myTutor(); const title = need(input.title, 120, true); const body = need(input.body, 4000, true); const subject = need(input.subject, 80);
      if (hasContacts(title) || hasContacts(body) || hasContacts(subject)) fail('Телефоны, ссылки и мессенджеры в публичных материалах запрещены.');
      if (key !== undefined && (!key || key.length > 64 || /[^A-Za-z0-9._:-]/u.test(key))) fail('Некорректный ключ повторной отправки', 400, 'invalid_idempotency_key');
      const fingerprint = key === undefined ? '' : Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([title, subject, body]))))).map(byte => byte.toString(16).padStart(2,'0')).join('');
      const list = learningOf().materials[t.id] ??= [];
      const receipts = load().materialCreateReceipts?.[t.id] ?? {};
      const receipt = key !== undefined && Object.hasOwn(receipts,key) ? receipts[key] : undefined;
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) fail('Этот ключ уже относится к другому материалу',409,'idempotency_conflict');
        const existing = list.find(m=>m.id===receipt.materialId);
        if (!existing) fail('Материал уже удалён',409,'material_deleted');
        return delay(existing!);
      }
      if (list.length >= TUTOR_MATERIAL_COUNT_LIMIT) fail(`Можно добавить до ${TUTOR_MATERIAL_COUNT_LIMIT} материалов`, 409, 'too_many');
      const m: TutorMaterial = { id: nextId('tm'), title, subject, body, createdAt: iso(Date.now()) }; list.unshift(m);
      if (key !== undefined) (load().materialCreateReceipts ??= {})[t.id] = {...receipts,[key]:{materialId:m.id,fingerprint}};
      save(); return delay(m);
    },
    async getMaterialCreation(key) {
      if (me().role !== 'tutor') fail('Раздел для репетиторов',403);
      const t = myTutor();
      if (!key || key.length > 64 || /[^A-Za-z0-9._:-]/u.test(key)) fail('Некорректный ключ повторной отправки',400,'invalid_idempotency_key');
      const receipts = load().materialCreateReceipts?.[t.id] ?? {};
      const receipt = Object.hasOwn(receipts,key) ? receipts[key] : undefined;
      if (!receipt) return delay({status:'not_found' as const});
      const material = (learningOf().materials[t.id] ?? []).find(item=>item.id===receipt.materialId);
      return material ? delay({status:'created' as const,material}) : delay({status:'removed' as const});
    },
    async removeMaterial(id) { const t = myTutor(); const store = learningOf(); const list = store.materials[t.id] ?? []; if (!list.some((m) => m.id === id)) fail('Материал не найден', 404); store.materials[t.id] = list.filter((m) => m.id !== id); save(); return delay(undefined); },
    async listTutorMaterials(tutorId) { if (!load().tutors.some((t) => t.id === tutorId && visibleInDemo(t))) fail('Анкета не найдена', 404); return delay((learningOf().materials[tutorId] ?? []).map(item=>hasContacts(item.subject)?{...item,subject:''}:item)); },
    async adminMetrics() {
      syncReadyFromStorage();
      const u = me(); if (u.role !== 'admin') fail('Раздел для администратора', 403);
      const s = load(); const l = learningOf(); const a = assistantOf();
      // Same inclusive ±30-day observation window as the Django admin summary.
      const now = Date.now();
      const lessonStart = now - 30 * DAY;
      const lessonEnd = now + 30 * DAY;
      const lessons = s.lessons.filter((x) => {
        const start = Date.parse(x.start);
        return start >= lessonStart && start <= lessonEnd;
      });
      const count = (status: Lesson['status']) => lessons.filter((x) => x.status === status).length;
      const tasks = { assigned: 0, submitted: 0, checked: 0, revision: 0 }; for (const r of l.records) if (r.taskStatus in tasks) tasks[r.taskStatus as keyof typeof tasks] += 1;
      const metrics: AdminMetrics = {
        lessonWindow: { from: iso(lessonStart), to: iso(lessonEnd) },
        users: { students: s.users.filter((x) => x.role === 'student').length, tutors: s.users.filter((x) => x.role === 'tutor').length },
        tutors: { published: s.tutors.filter(visibleInDemo).length, readyNow: s.tutors.filter((t) => visibleInDemo(t) && readyUntil(t.id)).length },
        lessons: { completed: count('completed'), confirmed: count('confirmed'), cancelled: count('cancelled'), pending: count('pending') },
        requests: { open: s.requests.filter((r) => r.status === 'open' && Date.parse(r.expiresAt) > now).length, total: s.requests.length },
        assistant: { threads: a.threads.length, userMessages: a.messages.filter((m) => m.role === 'user').length, withMatches: a.threads.filter((t) => a.messages.some((m) => m.threadId === t.id && m.matches.length)).length },
        learning: { records: l.records.filter((r) => r.covered).length, tasks, activeShares: l.shares.filter((x) => !x.revoked).length },
      };
      return delay(metrics);
    },
    async sendGuestAssistantMessage({ text: input, history }) {
      const text = input.trim();
      if (!text || textLength(text) > ASSISTANT_MESSAGE_LIMIT || history.length > 6) {
        throw new ApiError('Введите вопрос до 1500 символов.', 400);
      }
      const terms = text.toLocaleLowerCase('ru').match(/[\p{L}\p{N}]{4,}/gu) ?? [];
      const lesson = studyExamples.find((topic) => terms.some((term) =>
        topic.title.toLocaleLowerCase('ru').includes(term.slice(0, Math.max(4, term.length - 2)))));
      return delay({
        text: lesson?.body ?? 'На демонстрационном стенде есть готовые примеры. Попробуйте спросить, как найти процент от числа.',
        source: 'demo' as const,
        subjectCatalogUrl: null,
      }, 350);
    },
    async assistantStatus() { me(); return delay({ ai: false, provider: null, photo: false, matching: true, photoProvider: null, photoMaxAgeSeconds: null }); },
    async listAssistantThreads() { return delay(assistantHistory().slice(0, 50).map(threadView)); },
    async listAssistantHistory(cursor = '') {
      const [updated, id] = cursor.split('|');
      const threads = assistantHistory();
      const page = (cursor ? threads.filter((t) => t.updatedAt < updated || (t.updatedAt === updated && t.id < id)) : threads).slice(0, 51);
      const last = page[49];
      return delay({ items: page.slice(0, 50).map(threadView), nextCursor: page.length > 50 ? `${last.updatedAt}|${last.id}` : null });
    },
    async createAssistantThread() {
      const u = me(); if (u.role !== 'student') fail('Раздел для учеников', 403);
      const store = assistantOf(); const now = iso(Date.now());
      const t = { id: nextId('at'), userId: u.id, title: 'Новый подбор', createdAt: now, updatedAt: now, lastText: ASSISTANT_GREETING, matchedCount: 0, requestId: null, state: {} };
      store.threads.unshift(t); store.messages.push({ id: nextId('am'), threadId: t.id, role: 'assistant', text: ASSISTANT_GREETING, at: now, source: 'rules', draft: null, matches: [] }); save();
      return delay({ thread: threadView(t), messages: messagesOf(t.id) });
    },
    async getAssistantThread(id) { return delay({ thread: threadView(myThread(id)), messages: messagesOf(id) }); },
    async deleteAssistantThread(id) { const s = assistantOf(); myThread(id); s.threads = s.threads.filter((t) => t.id !== id); s.messages = s.messages.filter((m) => m.threadId !== id); save(); return delay(undefined); },
    async sendAssistantMessage(id, input) {
      const t = myThread(id); const text = input.trim(); const store = assistantOf();
      if (!text) fail('Напишите сообщение'); if (textLength(text) > ASSISTANT_MESSAGE_LIMIT) fail(`Сообщение слишком длинное: до ${ASSISTANT_MESSAGE_LIMIT} символов`);
      const userMessage = { id: nextId('am'), threadId: id, role: 'user' as const, text, at: iso(Date.now()), source: null, draft: null, matches: [] };
      if (!t.state.searching && !ASSISTANT_SEARCH.test(text)) {
        const offline = { id: nextId('am'), threadId: id, role: 'assistant' as const, text: ASSISTANT_OFFLINE, at: iso(Date.now() + 1), source: 'rules' as const, draft: null, matches: [] };
        store.messages.push(userMessage, offline); if (t.title === 'Новый подбор') t.title = text.slice(0, 60);
        t.updatedAt = offline.at; t.lastText = offline.text; save(); return delay({ messages: [assistantMessageView(userMessage), assistantMessageView(offline)], thread: threadView(t) }, 500);
      }
      let state = t.state; state.searching = true; const found = helper.extract(text, state.awaiting);
      if (state.awaiting === 'goal' && !found.goal) found.goal = text.slice(0, 120);
      state = helper.merge(state, found); delete state.awaiting;
      const question = helper.FORCE.test(text) && state.subjects?.length ? null : helper.nextQuestion(state);
      if (question) { state.awaiting = question; state.asked = [...new Set([...(state.asked ?? []), question])]; }
      const published = load().tutors.filter(visibleInDemo);
      const matches = question ? [] : helper.match(state, published);
      const names = Object.fromEntries(published.map((x) => [x.id, x.name]));
      if (!question) state.searching = false;
      const reply = { id: nextId('am'), threadId: id, role: 'assistant' as const, text: helper.ruleReply(state, matches, names, question), at: iso(Date.now() + 1), source: 'rules' as const, draft: question ? null : helper.draftRequest(state), needsSubject: question === 'subject', matches };
      store.messages.push(userMessage, reply);
      if (t.title === 'Новый подбор') t.title = state.subjects?.length ? state.subjects.join(', ') + (state.goal ? `, ${state.goal[0].toLowerCase()}${state.goal.slice(1)}` : '') : text.slice(0, 60);
      t.state = state; t.updatedAt = reply.at; t.lastText = reply.text.slice(0, 140); t.matchedCount = new Set(store.messages.filter((m) => m.threadId === id).flatMap((m) => m.matches.map((x) => x.tutorId))).size;
      save(); return delay({ messages: [assistantMessageView(userMessage), assistantMessageView(reply)], thread: threadView(t) }, 500);
    },
    async sendAssistantPhoto(id, file, text, requestId = crypto.randomUUID()) {
      const t = myThread(id); const store = assistantOf(); if (!file.type.startsWith('image/')) fail('Это не похоже на фото. Пришлите JPG, PNG или WEBP');
      const jobId = `photo-${requestId}`;
      if (store.messages.some((m) => m.threadId === id && m.id === jobId)) return delay({ id: jobId });
      if ((text?.length ?? 0) > 500) fail('Подпись к фото: до 500 символов');
      if (text && hasContacts(text)) fail('Уберите контакты из подписи к фото');
      const userMessage = { id: jobId, threadId: id, role: 'user' as const, text: text ? `Фото задания. ${text}` : 'Фото задания', at: iso(Date.now()), source: null, draft: null, matches: [] };
      const offline = { id: nextId('am'), threadId: id, role: 'assistant' as const, text: 'Сейчас не получается разобрать фото. Попробуйте ещё раз чуть позже или напишите задание текстом.', at: iso(Date.now() + 1), source: 'rules' as const, draft: null, matches: [] };
      store.messages.push(userMessage, offline); t.updatedAt = offline.at; t.lastText = offline.text; save();
      return delay({ id: jobId });
    },
    async getAssistantPhoto(id, jobId) {
      myThread(id);
      const messages = messagesOf(id);
      const index = messages.findIndex((m) => m.id === jobId && m.id.startsWith('photo-'));
      if (index < 0) fail('Задание не найдено', 404);
      return delay({ id: jobId, status: 'failed' as const, messages: messages.slice(index, index + 2) });
    },
    async createRequestFromAssistant(id) {
      const t = myThread(id); const s = load();
      const existing = t.requestId && s.requests.find((r) => r.id === t.requestId);
      if (existing) return delay(withExpiry(existing as StudyRequest));
      const draft = helper.draftRequest(t.state); if (!draft) fail('Сначала расскажите, по какому предмету нужны занятия');
      const created = await this.createRequest(draft!); t.requestId = created.id; t.state.requestId = created.id; save();
      return created;
    },
    async draftLessonPlan(input) {
      const u = me(); if (u.role !== 'tutor') fail('Раздел для репетиторов', 403);
      if (!input.subject.trim() || !input.topic.trim()) fail('Укажите предмет и тему занятия');
      const minutes = input.minutes ?? 60;
      return delay({ source: 'template' as const, text: `Тема: ${input.topic}\n1. Повторить исходные знания ученика (${Math.max(5, Math.floor(minutes / 6))} мин).\n2. Разобрать тему на примерах (${Math.floor(minutes / 3)} мин).\n3. Ученик решает задачи сам, преподаватель разбирает ошибки (${Math.floor(minutes / 3)} мин).\n4. Подвести итог и дать задание на дом.` });
    },
    async listFavorites() {
      const user = me();
      if (user.role !== 'student') fail('Раздел для учеников', 403);
      const s = load();
      return delay((s.favoriteTutorIds?.[user.id] ?? []).flatMap(id => s.tutors.filter(t => t.id === id && visibleInDemo(t))));
    },
    async setFavorite(tutorId, saved) {
      const user = me();
      if (user.role !== 'student') fail('Раздел для учеников', 403);
      const s = load();
      if (saved && !s.tutors.some(t => t.id === tutorId && t.id !== user.tutorId && visibleInDemo(t))) fail('Анкета недоступна', 404);
      const byOwner = s.favoriteTutorIds ??= {};
      const current = byOwner[user.id] ?? [];
      if (current.includes(tutorId) !== saved) {
        byOwner[user.id] = saved ? [tutorId, ...current] : current.filter(id => id !== tutorId);
        save();
      }
    },
    async listMyTutors() {
      const u = me(); const s = load(); const byTutor = new Map<string, Lesson[]>();
      s.lessons.filter((l) => l.studentId === u.id).forEach((l) => byTutor.set(l.tutorId, [...(byTutor.get(l.tutorId) ?? []), l]));
      return delay([...byTutor.entries()].map(([tutorId, ls]) => {
        const done = ls.filter((l) => l.status === 'completed');
        const related = done.length ? done : ls.filter(l => ['pending', 'confirmed'].includes(l.status));
        return {
          tutorId, name: ls[0].tutorName, photo: ls[0].tutorPhoto, subject: ls[0].subject, subjects: [...new Set(related.map(l => l.subject).filter(Boolean))].sort(),
          lessonsCount: done.length, lastLesson: done.map((l) => l.start).sort().at(-1) ?? null,
          profileVisible: s.tutors.some((t) => t.id === tutorId && visibleInDemo(t)),
          conversationId: s.conversations.find((c) => c.studentId === u.id && c.tutorId === tutorId)?.id ?? null,
        };
      }));
    },

    async adminCancellations() {
      return delay(load().lessons.filter((l) => l.status === 'cancelled').map((l) => ({ lessonId: l.id, tutorName: l.tutorName, studentName: l.studentName, by: l.cancelledBy ?? 'student', cancelledBy: l.cancelledBy ?? null, reason: l.cancelReason ?? '', at: l.start, cancelledAt: l.cancelledAt ?? null, late: l.cancelledAt ? new Date(l.start).getTime() - Date.parse(l.cancelledAt) < 4 * HOUR : null })));
    },
    async adminDisputes() { const s = load(); return delay(s.disputes.map((d) => ({ ...d, lesson: s.lessons.find((l) => l.id === d.lessonId) as Lesson }))); },
    async adminResolveDispute(id, outcome) {
      const s = load(); const d = s.disputes.find((x) => x.id === id); if (!d) fail('Спор не найден', 404);
      const dispute = d as Dispute; dispute.status = outcome === 'refund' ? 'resolved_refund' : 'resolved_paid';
      dispute.resolution = `Решение в пользу ${outcome === 'refund' ? 'ученика' : 'репетитора'}. Оплату и возврат согласуйте напрямую.`;
      const l = s.lessons.find((x) => x.id === dispute.lessonId);
      if (l) { note(l.studentId, 'payment', 'Спор решён', dispute.resolution, `/me/disputes/${id}`); note(tutorUserId(l.tutorId), 'payment', 'Спор решён', dispute.resolution, `/tutor/disputes/${id}`); }
      save(); return delay(dispute);
    },
    async adminReviewQueue() {
      if (me().role !== 'admin') fail('Раздел доступен только администратору', 403);
      const s = load();
      const names = new Map(s.tutors.map((t) => [t.id, t.name]));
      return delay(s.reviews.filter((r) => r.status === 'pending').map((r) => ({ ...r, tutorName: names.get(r.tutorId) })));
    },
    async adminModerateReview(id, approve, comment, expectedRevision) {
      if (me().role !== 'admin') fail('Раздел доступен только администратору', 403);
      const s = load(); const r = s.reviews.find((x) => x.id === id); if (!r) fail('Отзыв не найден', 404);
      const review = r as Review;
      if (expectedRevision != null && expectedRevision !== (review.revision ?? 1)) fail('Отзыв изменился, обновите очередь', 409);
      if (review.status !== 'pending') fail('Отзыв уже проверен');
      const reason = comment?.trim() ?? '';
      if (!approve && (!reason || textLength(reason) > 500)) fail('Объясните, что исправить: до 500 символов');
      if (!approve && hasContacts(reason)) fail('Не указывайте контакты в причине');
      review.rejectionNote = approve ? null : reason;
      review.status = approve ? 'published' : 'rejected';
      if (approve) { const t = s.tutors.find((x) => x.id === review.tutorId); if (t) { const all = s.reviews.filter((x) => x.tutorId === t.id && x.status === 'published'); t.reviewsCount = all.length; t.rating = Math.round((all.reduce((a, x) => a + x.rating, 0) / all.length) * 10) / 10; } }
      const lesson = s.lessons.find((x) => x.id === review.lessonId);
      note(lesson?.studentId, 'review', approve ? 'Отзыв опубликован' : 'Отзыв можно исправить', approve ? `Спасибо! Ваш отзыв о ${review.tutorId ? lesson?.tutorName : ''} виден в анкете.` : reason, approve ? publishedReviewPath(review.tutorId, review.id) : `/me/lessons/${review.lessonId}/review`);
      if (approve) note(tutorUserId(review.tutorId), 'review', 'Новый отзыв', `${review.authorName}: оценка ${review.rating}`, '/tutor/reviews');
      save(); return delay(review);
    },
    async adminModerateDocument(id, approve, reason, comment, expectedRevision) {
      if (me().role !== 'admin') fail('Нет доступа', 403);
      const s = load();
      const doc = Object.values(s.documents).flat().find((d) => d.id === id);
      if (!doc) throw new ApiError('Документ не найден', 404);
      if (expectedRevision !== (doc.revision ?? 1)) throw new ApiError('Документ заменён. Обновите список и скачайте новый файл.', 409, 'document_changed');
      if (doc.status !== 'checking') throw new ApiError('Документ уже проверен', 409);
      if (!approve) {
        if (!reason || !rejectionReason[reason]) throw new ApiError('Выберите причину отклонения', 400);
        const noteText = comment?.trim() ?? '';
        if (textLength(noteText) > 500) fail('Комментарий должен быть не длиннее 500 символов');
        if (reason === 'other' && !noteText) fail('Объясните, что нужно исправить');
        if (hasContacts(noteText)) fail('Не указывайте контакты в комментарии');
        doc.rejectionReason = reason;
        doc.rejectionComment = noteText || null;
      }
      doc.status = approve ? 'approved' : 'rejected';
      const tutor = s.tutors.find((t) => (s.documents[t.id] ?? []).some((d) => d.id === id));
      if (tutor) {
        tutor.documentsVerified = s.documents[tutor.id].some((d) => d.status === 'approved');
        if (!approve && reason) note(tutorUserId(tutor.id), 'system', 'Нужно заменить документ', rejectionReason[reason].instruction, `/tutor/documents#replace-${doc.id}`);
      }
      save();
      return delay(doc);
    },
    async adminDocuments(cursor) {
      if (me().role !== 'admin') fail('Нет доступа', 403);
      const s = load();
      const items = s.tutors.flatMap((t) => (s.documents[t.id] ?? []).filter((d) => d.status === 'checking').map((d) => ({ ...d, tutorName: t.name }))).filter((d) => !cursor || d.id > cursor).sort((a, b) => a.id.localeCompare(b.id));
      return delay({ items: items.slice(0, 100), nextCursor: items.length > 100 ? items[99].id : null });
    },
    async adminChatReports(filter) {
      const admin = me();
      if (admin.role !== 'admin') fail('Раздел доступен только администратору', 403);
      const chain = load().chatReports ?? [];
      const start = filter.cursor ? chain.findIndex((r) => r.id === filter.cursor) + 1 : 0;
      const cases = filter.id ? chain.filter((r) => r.id === filter.id) : chain.slice(start).filter((r) => Boolean(r.resolvedAt) === (filter.status === 'resolved'));
      return delay({ items: cases.slice(0, 100).map((r) => chatReportView(r, admin.id)), nextCursor: cases.length > 100 ? cases[99].id : null });
    },
    async adminChatReportDecision(id, action, outcome) {
      const admin = me();
      if (admin.role !== 'admin') fail('Раздел доступен только администратору', 403);
      const c = (load().chatReports ?? []).find((r) => r.id === id);
      if (!c) throw new ApiError('Жалоба не найдена', 404);
      if (c.resolvedAt) fail('По жалобе уже принято решение', 409);
      if (c.assigneeId && c.assigneeId !== admin.id) fail('Жалобу уже взял другой сотрудник', 409);
      if (action === 'assign') {
        c.assigneeId = admin.id;
        c.assigneeName = admin.name;
      } else {
        if (c.assigneeId !== admin.id) fail('Сначала возьмите жалобу в работу', 409);
        if (!outcome) throw new ApiError('Укажите результат проверки', 400);
        c.outcome = outcome; c.resolvedAt = iso(Date.now());
        notify(c.reporterId, { kind: 'message', title: 'Жалоба рассмотрена', text: `№ ${id}: ${outcome === 'confirmed' ? 'Нарушение подтверждено' : 'Нарушение не подтверждено'}.`, link: null });
      }
      save(); return delay(chatReportView(c, admin.id));
    },
    async adminProfileQueue() {
      const s = load();
      return delay(s.tutors.filter((t) => ['published', 'review', 'hidden'].includes(t.status) || s.documents[t.id]?.some((d) => d.status === 'checking')).map((t): AdminProfile => ({ tutorId: t.id, email: s.users.find((u) => u.tutorId === t.id)?.email ?? '', submittedAt: s.profileReview?.[t.id]?.submittedAt ?? iso(0), profile: s.profiles[t.id] ?? profileOf(t), documents: s.documents[t.id] ?? [] })));
    },
    async adminModerateProfile(tutorId, approve, comment, expectedSubmittedAt) {
      const s = load(); const t = s.tutors.find((x) => x.id === tutorId); if (!t) fail('Анкета не найдена', 404);
      const tutor = t as Tutor; const p = s.profiles[tutor.id] ?? profileOf(tutor);
      const queue = (s.profileReview ??= {});
      const submittedAt = queue[tutorId]?.submittedAt ?? iso(0);
      if (expectedSubmittedAt && expectedSubmittedAt !== submittedAt) fail('Анкета изменилась. Обновите список и откройте её заново.', 409, 'profile_changed');
      if (!['published', 'review', 'hidden'].includes(tutor.status)) fail('Анкета ещё не опубликована');
      if (!approve && !comment?.trim()) fail('Напишите, что нужно исправить');
      tutor.status = approve ? 'published' : 'hidden'; p.status = tutor.status; p.moderationPending = tutor.moderationPending = false; queue[tutorId] = { submittedAt, reviewedAt: iso(Date.now()) }; p.moderationNote = approve ? null : comment?.trim(); s.profiles[tutor.id] = p;
      note(tutorUserId(tutor.id), 'system', approve ? 'Анкета опубликована' : 'Анкету нужно доработать', approve ? 'Теперь ученики видят вас в каталоге.' : (comment ?? ''), '/tutor/profile');
      save(); return delay(p);
    },
  };
}

/** Данные для пререндера каталога и анкет: синхронно, без ожидания. */
export const staticTutors = (variedPrices = !import.meta.env.VITE_API_URL): Tutor[] => seedTutors(variedPrices);
