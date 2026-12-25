/**
 * Контракт данных между фронтендом и бэкендом TopRepet.
 * Даты передаются строками ISO 8601 в UTC, деньги целыми рублями.
 * Цена для ученика = цена репетитора + сервисный сбор 10% (считает бэкенд, фронтенд только показывает).
 */

export type Id = string;
export type IsoDate = string;
export type Role = 'student' | 'tutor' | 'admin';

export interface User {
  canSwitchRole?: boolean;
  id: Id;
  role: Role;
  name: string;
  email: string;
  emailVerified: boolean;
  timezone: string;
  /** Для репетитора: id его анкеты. */
  tutorId?: Id;
  onboarded: boolean;
  photo?: string | null;
  /** Какие уведомления присылать на почту. */
  notifications?: { lessons: boolean; messages: boolean; reminders: boolean };
}

export interface Achievement { title: string; text: string }

export type TutorStatus = 'draft' | 'review' | 'published' | 'hidden';

/** Длительность стандартного урока: все цены в контракте указаны за него. */
export const LESSON_MINUTES = 60;
export const TUTOR_HEADLINE_MAX_LENGTH = 120;

export interface Tutor {
  lessonFormat?: 'online' | 'in_person' | 'both';
  canContact?: boolean;
  durations?: number[];
  id: Id;
  name: string;
  photo: string;
  photoSrcSet?: string;
  headline: string;
  subjects: string[];
  cardSubjects: string;
  helpTopics: string[];
  experience: string;
  intro: string;
  approach: string;
  achievements: Achievement[];
  /** Цена, которую получает репетитор за стандартный урок (LESSON_MINUTES). */
  price: number;
  /** Цена для ученика за стандартный урок (сбор уже добавлен сервером). */
  studentPrice: number;
  /** Длительность бесплатного знакомства в минутах, выбирает репетитор. 0 — знакомства нет. */
  introMinutes: number;
  rating: number | null;
  reviewsCount: number;
  status: TutorStatus;
  timezone: string;
  /** Хотя бы один диплом или сертификат проверен администратором. */
  documentsVerified?: boolean;
  /** Новая или изменённая опубликованная анкета ждёт проверки. */
  moderationPending?: boolean;
}

export interface TutorFilter {
  durationMin?: number;
  lessonFormat?: 'online'|'in_person';
  lessonBudgetMax?: number;
  query?: string;
  subject?: string | null;
  subjects?: string[];
  priceMin?: number | null;
  priceMax?: number | null;
  readyNow?: boolean;
  hasIntro?: boolean;
  sort?: 'recommended' | 'price_asc' | 'price_desc';
  cursor?: string | null;
  limit?: number;
}

export interface Page<T> { items: T[]; total: number; nextCursor: string | null }

export interface Slot { start: IsoDate; available: boolean }

export type LessonKind = 'intro' | 'regular';
export type LessonStatus =
  | 'pending' // ждёт подтверждения репетитора
  | 'confirmed'
  | 'declined'
  | 'expired' // репетитор не ответил вовремя
  | 'cancelled'
  | 'completed'
  | 'no_show_student'
  | 'no_show_tutor'
  | 'disputed';

export type PaymentState = 'none' | 'hold' | 'captured' | 'refunded' | 'paid_out';

export interface Lesson {
  agreedFormat?:'online'|'in_person';
  id: Id;
  kind: LessonKind;
  tutorId: Id;
  tutorName: string;
  tutorPhoto: string;
  studentId: Id;
  studentName: string;
  /** Фото ученика: видно репетитору. */
  studentPhoto?: string | null;
  subject: string;
  topic?: string;
  start: IsoDate;
  durationMin: number;
  status: LessonStatus;
  /** Сколько платит ученик. */
  price: number;
  /** Сколько получает репетитор. */
  tutorPrice: number;
  payment: PaymentState;
  /** Крайний срок подтверждения для pending. */
  confirmBy?: IsoDate;
  meetingUrl?: string | null;
  cancelReason?: string;
  cancelledBy?: Role;
  cancelledAt?: IsoDate;
  declineReason?: string;
  /** Предложенный перенос, ждёт ответа второй стороны. */
  moveProposal?: { start: IsoDate; by: Role } | null;
  reviewId?: Id | null;
  disputeId?: Id | null;
  seriesId?: Id | null;
}

export interface CreateBookingInput {
  idempotencyKey?: string;
  tutorId: Id;
  kind: LessonKind;
  start: IsoDate;
  durationMin: number;
  subject: string;
  topic?: string;
  /** Цена за всю длительность, показанная пользователю при подтверждении. */
  expectedPrice?: number;
  allowOverlap?: boolean;
  /** Если запись создана из отклика на заявку. */
  requestId?: Id;
}

export type RequestStatus = 'paused' | 'open' | 'booked' | 'expired' | 'closed';

export interface StudyRequest {
  /** Present only in the signed-in tutor’s request feed. */
  respondedByMe?: boolean;
  /** Owner detail only, never included for other participants. */
  linkedLesson?: { id: Id; status: LessonStatus } | null;
  id: Id;
  /** Private owner key; anonymous previews return an empty string, never an account ID. */
  studentId: Id;
  studentName: string;
  studentPhoto?: string | null;
  /** Предметы одной строкой: «Математика, Физика» или свой предмет. */
  subject: string;
  subjects?: string[];
  /** Предмет, который ученик написал сам: такую заявку видят все репетиторы. */
  customSubject?: string;
  goal: string;
  level: string;
  budgetMin?: number | null;
  strictBudget?: boolean;
  budgetDurationMin?: number | null;
  budgetMax: number | null;
  schedule: string[];
  description: string;
  status: RequestStatus;
  createdAt: IsoDate;
  expiresAt: IsoDate;
  responsesCount: number;
}

export interface CreateRequestInput {
  subjects: string[];
  customSubject: string;
  goal: string;
  level: string;
  budgetMin?: number | null;
  strictBudget?: boolean;
  budgetDurationMin?: number | null;
  budgetMax: number | null;
  schedule: string[];
  description: string;
}

export type ResponseStatus = 'sent' | 'accepted' | 'declined' | 'closed';

export interface RequestResponse {
  durationMin?: number;
  id: Id;
  requestId: Id;
  tutorId: Id;
  tutorName: string;
  tutorPhoto: string;
  tutorRating: number | null;
  price: number;
  message: string;
  slots: IsoDate[];
  status: ResponseStatus;
  createdAt: IsoDate;
}

export interface AppointmentSnapshot {
  offer:{revision:number;mine:boolean;status:'pending'|'accepted'|'declined';subject:string;start:string;minutes:number;format:'online'|'in_person';price:number;lesson:string|null}|null;
  options:{subjects:string[];durations:number[];formats:('online'|'in_person')[];rate:number;timezone:string}|null;
  slots?:string[];
}
export interface Conversation {
  id: Id;
  peerName: string;
  peerPhoto: string | null;
  peerRole: Role;
  /** Присутствие передаётся сервером, если пользователь разрешил его показывать. */
  peerOnline?: boolean;
  lastMessage: string;
  updatedAt: IsoDate;
  unread: number;
  tutorId: Id;
  studentId: Id;
  /** У ученика ссылка на анкету доступна только при публичном показе. */
  profileVisible?: boolean;
  /** Один из собеседников заблокировал диалог после жалобы. */
  blocked?: boolean;
}

export type MessageKind = 'text' | 'event' | 'proposal' | 'photo';

export interface Message {
  id: Id;
  conversationId: Id;
  authorId: Id | null; // null — системное событие
  kind: MessageKind;
  text: string;
  at: IsoDate;
  proposalStart?: IsoDate;
  /** Для своих сообщений: собеседник уже открыл диалог. */
  read?: boolean;
  imageUrl?: string;
  /** Карточка-таблица внутри сообщения (отклик на заявку): заголовок и строки «название — значение». */
  card?: MessageCard;
}

export interface MessageCard { title: string; rows: [string, string][] }

export interface MessageCard { title: string; rows: [string, string][] }

export interface Card { id: Id; brand: string; last4: string; primary: boolean }

export type PaymentKind = 'hold' | 'charge' | 'refund' | 'release';

export interface PaymentRecord {
  id: Id;
  lessonId: Id;
  title: string;
  amount: number;
  kind: PaymentKind;
  at: IsoDate;
  cardLast4: string;
}

export interface Finance {
  /** История старых записей, а не расчёты или обещания выплаты. */
  archiveOnly?: true;
  available: number;
  pending: number;
  paidThisMonth: number;
  entries: { id: Id; title: string; amount: number; status: 'pending' | 'paid' | 'held'; at: IsoDate }[];
}

export interface PayoutSettings { inn: string; cardLast4: string | null; selfEmployedConfirmed: boolean }

export interface Notification {
  id: Id;
  kind: 'lesson' | 'request' | 'message' | 'payment' | 'review' | 'system';
  title: string;
  text: string;
  at: IsoDate;
  read: boolean;
  link: string | null;
}

export interface Review {
  voteStatus?: 'current'|'archived'|'unknown';
  source?: 'lesson'|'conversation'|'unknown';
  id: Id;
  lessonId: Id | null;
  tutorId: Id;
  authorName: string;
  authorNote: string;
  rating: number;
  text: string;
  status: 'pending' | 'published' | 'rejected';
  createdAt: IsoDate;
  reply: string | null;
  rejectionNote?: string | null;
  revision?: number;
}

export type DisputeStatus = 'open' | 'tutor_replied' | 'resolved_refund' | 'resolved_paid';

export interface Dispute {
  id: Id;
  lessonId: Id;
  reason: string;
  text: string;
  status: DisputeStatus;
  createdAt: IsoDate;
  tutorReply: string | null;
  resolution: string | null;
}

export interface ProblemInput { lessonId: Id; reason: string; text: string }

export interface WeekInterval { from: string; to: string } // «18:00»
export interface WeekSchedule { days: { weekday: number; intervals: WeekInterval[] }[]; timeZone?: string } // 1 — понедельник
export interface ScheduleException { date: string; kind: 'off' | 'extra' | 'replace'; intervals: WeekInterval[] }

export type ContactKind = 'email' | 'phone';
export type ContactState = Record<ContactKind, boolean> & {pending?: Partial<Record<ContactKind, string>>};
export interface TutorProfileDraft {
  contactProofMode?: 'local';
  publicationPolicy?: 'moderated';
  lessonFormat?: '' | 'online' | 'in_person' | 'both';
  name: string;
  headline: string;
  about: string;
  approach: string;
  subjects: string[];
  /** Темы опубликованных разборов: subjectKey/slug. */
  studyTopicKeys?: string[];
  levels: string[];
  experience: string;
  education: Achievement[];
  price: number;
  introMinutes: number;
  durations: number[];
  photo: string | null;
  status: TutorStatus;
  ownerPaused?: boolean;
  slug: string;
  /** Комментарий модератора, если анкету вернули на доработку. */
  moderationNote?: string | null;
  moderationPending?: boolean;
  /** Owner/moderator only: the displayed editable version is not yet public. */
  editingVersionState?: 'pending' | 'rejected' | null;
}

export type DocumentRejectionReason = 'unreadable' | 'incomplete' | 'wrong_type' | 'other';
export interface TutorDocument { revision: number; downloadUrl?: string | null; id: Id; title: string; status: 'uploaded' | 'checking' | 'approved' | 'rejected'; rejectionReason?: DocumentRejectionReason | null; rejectionComment?: string | null }

export interface StudentSummary { id: Id; name: string; note: string; lessonsCount: number; nextLesson: IsoDate | null }
export interface TutorSummary { tutorId: Id; name: string; photo: string; subject: string; subjects?: string[]; lessonsCount: number; lastLesson: IsoDate | null; profileVisible: boolean; conversationId: Id | null }

export interface AdminCancellation { lessonId: Id; tutorName: string; studentName: string; by: Role; cancelledBy?: Role | null; reason: string; at: IsoDate; cancelledAt?: IsoDate | null; late: boolean | null }

/** Анкета в очереди на проверку (админка). */
export interface AdminProfile { documents?: TutorDocument[]; tutorId: Id; email: string; submittedAt: IsoDate; decisionRevision?: string; profile: TutorProfileDraft }

/** Помощник по подбору репетиторов. */
export type AssistantSource = 'gigachat' | 'rules' | 'template';
export interface AssistantMatch { tutor: Tutor; reasons: string[] }
export interface AssistantMessage {
  id: Id;
  role: 'user' | 'assistant';
  text: string;
  at: IsoDate;
  /** Чем составлен ответ: языковой моделью или правилами. */
  source: AssistantSource | null;
  tutors: AssistantMatch[];
  draft: CreateRequestInput | null;
  needsSubject?: boolean;
  /** Optional, server-validated subject-only catalog link after a solved task. */
  subjectCatalogUrl?: string | null;
  completedExplanation?: boolean;
}
export interface AssistantThread {
  humanHelp?: 'idle'|'offered'|'declined';
  id: Id;
  title: string;
  createdAt: IsoDate;
  updatedAt: IsoDate;
  lastText: string;
  matchedCount: number;
  requestId: Id | null;
}
export interface GuestAssistantTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface GuestAssistantInput {
  text: string;
  history: GuestAssistantTurn[];
}

export interface GuestAssistantReply {
  text: string;
  source: 'gigachat' | 'demo';
  subjectCatalogUrl: string | null;
}

export interface AssistantHistoryPage { items: AssistantThread[]; nextCursor: string | null }
export interface AssistantThreadDetail { thread: AssistantThread; messages: AssistantMessage[]; pendingPhotoId?: Id | null }
export type AssistantPhoto =
  | { id: Id; status: 'queued' | 'running' }
  | { id: Id; status: 'done' | 'failed'; messages: AssistantMessage[] };
export interface AssistantStatus {
  /** Configuration, not live provider health. */
  ai: boolean;
  provider: string | null;
  photo: boolean;
  matching: boolean;
  photoProvider: 'stub' | 'gigachat' | null;
  photoMaxAgeSeconds: number | null;
}

/** Учебная история. */
export type TaskStatus = 'none' | 'assigned' | 'submitted' | 'checked' | 'revision';
export interface LessonRecord {
  id: Id;
  lessonId: Id;
  subject: string;
  lessonStart: IsoDate;
  tutorId: Id;
  tutorName: string;
  covered: string;
  difficulties: string;
  nextTask: string;
  taskStatus: TaskStatus;
  studentAnswer: string;
  tutorFeedback: string;
  plan: string;
  planShared: boolean;
  updatedAt: IsoDate;
}
export interface LessonRecordInput { covered: string; difficulties: string; nextTask: string }
export interface LearningHistory { subjects: string[]; items: LessonRecord[] }
export interface LearningSummary {
  completedLessons: number;
  bySubject: { subject: string; lessons: number; topics: string[] }[];
  tasks: { assigned: number; submitted: number; checked: number; revision: number };
  openTasks: { lessonId: Id; subject: string; nextTask: string; status: TaskStatus }[];
  difficulties: string[];
}
export interface HistoryShare { id: Id; tutorId: Id; tutorName: string; tutorPhoto: string; recordIds: Id[]; records?: Pick<LessonRecord, 'id' | 'subject' | 'lessonStart'>[]; createdAt: IsoDate }
export interface SharedStudentHistory {
  shareId: Id;
  studentId: Id;
  studentName: string;
  sharedAt: IsoDate;
  records: { id: Id; subject: string; lessonStart: IsoDate; tutorName: string; covered: string; difficulties: string; nextTask: string; taskStatus: TaskStatus }[];
}
export interface ReadyTutor { tutor: Tutor; until: IsoDate }
export interface TutorMaterial { id: Id; title: string; subject: string; body: string; createdAt: IsoDate; publishedTopicUrl?: string | null }
export type TutorMaterialCreation = { status: 'created'; material: TutorMaterial } | { status: 'not_found' } | { status: 'removed' };

export interface AdminMetrics {
  lessonWindow?: { from: IsoDate; to: IsoDate };
  users: { students: number; tutors: number };
  tutors: { published: number; readyNow: number };
  lessons: { completed: number; confirmed: number; cancelled: number; pending: number };
  requests: { open: number; total: number };
  assistant: { threads: number; userMessages: number; withMatches: number };
  learning: { records: number; tasks: { assigned: number; submitted: number; checked: number; revision: number }; activeShares: number };
}

/** Launch never exposes a subscription or a checkout. */
export type ProAction = 'trial' | 'sandbox' | 'catalog' | 'link' | 'closed' | 'returnDate';
export type ProMaterialKind = 'plan'|'tasks'|'test'|'homework'|'explain'|'errors';
export interface ProMaterialInput { requestId?:string; kind:ProMaterialKind; topic:string; level:string; goal:string }
export interface ProMaterialDraft extends ProMaterialInput { id:string; body:string; createdAt:string; updatedAt:string }
export interface ProMaterialShelf { available:boolean; canCreate:boolean; drafts:ProMaterialDraft[] }
export interface ListingMetrics {
  impressions:number|null; views:number|null; contacts:number|null; viewsAfterImpression:number|null; contactsAfterView:number|null;
  impressionToView:number|null; viewToContact:number|null;
}
export interface ListingPeriod extends ListingMetrics { from:string; to:string; coverage:'none'|'partial'|'observed' }
export interface ListingInsights {
  unit:'consented_visit_30m'; observedFrom:string|null; observedUntil:string;
  current:ListingPeriod; previous:ListingPeriod; daily:(ListingMetrics & {date:string})[];
  sources:{source:string;visits:number;contacts:number|null}[];
}
export interface ProfileStats {
  conversations30d:{newDialogs:number;observedForDay:number;answeredInDay:number};
  profileHistory?:{createdAt:string;fullMonth:boolean};
}
export interface ProState {
  profileHistory?:{createdAt:string;fullMonth:boolean};
  salesOpen?: boolean;
  conversations30d?: {newDialogs:number;observedForDay:number;answeredInDay:number};
  revision: number;
  tier: 'free' | 'trial' | 'paid';
  visibility: 'catalog' | 'link' | 'closed';
  returnOn?: string | null;
  returnContext?: {openRequests:number; published:boolean; proDaysLeft:number} | null;
  trialUntil: string | null;
  paidUntil: string | null;
  price: number;
  receipt: { id: string; amount: number; endsAt: string } | null;
}

export interface PracticeSchedule {
  today:string;goal:string;target:string|null;minutes:number|null;resumeOn:string|null;
  baseline:{score:number;total:number}|null;
  progress:{topic:string;title:string;subject:string;fresh:number;newCorrect:number;errors:number;skips:number;repeats:number;repeatCorrect:number}[];
}

export interface StudyHistoryItem {id:string;subject:string;title:string;score:number;total:number;checkedAt:string;wrongPositions:number[]|null;revision:string|null}

export interface PersonalPractice {
  schedule?:PracticeSchedule;
  salesOpen?: boolean;
  preferred: string;
  requests: { id: string; label: string }[];
  revision: number;
  topic: string;
  active: boolean;
  topics: { key: string; subject: string; title: string }[];
  trialEnd: string | null;
  paidEnd: string | null;
  receipt?: { id: string; amount: number; until: string };
  practice?: {
    newCorrect: number; seen: number; total: number; errors: number; skips: number;
    nextRepeat: string | null; repeatBankExhausted?: boolean;
    question?: { position: number; prompt: string; version: string; options: string[]; repeat: boolean; exampleKey?: string | null };
  };
  feedback?: { outcome: 'correct' | 'skipped' | 'wrong'; explanation: string; correct: string };
}

export interface Placement {
  pro?: ProState;
  mode: 'free';
  visible: boolean;
  published: boolean;
  trialEndsAt: null;
  endsAt: null;
  mockPriceRub: null;
  lastOrder: null;
}

/** Обращение по чату доступно только модераторам; переписка не входит в карточку. */
export interface ChatReport {
  id: Id;
  reason: string;
  blocked: boolean;
  studentName: string;
  tutorName: string;
  fromRole: 'student' | 'tutor' | null;
  createdAt: IsoDate;
  resolvedAt: IsoDate | null;
  assigneeName: string | null;
  assignedToMe: boolean;
  outcome: ChatReportOutcome | null;
}
export type ChatReportOutcome = 'confirmed' | 'not_confirmed';

// Only comparison fields already visible in an eligible request preview.
// Optional metadata also tolerates an older API during a rolling update.
export interface SavedRequestMatch {
  id:string; subject:string; budgetMin?:number|null; budgetMax?:number|null;
  budgetDurationMin?:number|null; strictBudget?:boolean; expiresAt?:IsoDate;
}

export interface SavedRequestSearches {
  revision:number; page:number; digestEnabled:boolean; paused:boolean; subjects:string[];
  searches:{id:number; subject:string; minBudget:number|null; duration:number|null}[];
  count:number; lastDigestCount:number; matches:SavedRequestMatch[]; lastDigest:SavedRequestMatch[];
}
export type SavedRequestChange =
  | {action:'add'; subject:string; minBudget:number|null; duration:number|null}
  | {action:'remove'; id:number} | {action:'digest'; enabled:boolean};


export interface SupportSnapshot {
  order:PreviewOrder; until:string|null; revision:number; canEdit:boolean;
  audit:{action:'bonus'|'correction'|'refund';days:number;reason:string;at:string;before:string|null;after:string|null}[];
}

export interface PreviewOrder {
  id: string; product: 'pro' | 'plus'; amount: number; currency: 'RUB';
  status: 'pending' | 'confirmed' | 'cancelled' | 'refunded';
  receiptStatus: 'none' | 'pending' | 'failed' | 'delivered';
  until: string | null; receipt: string | null;
}
