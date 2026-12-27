import type { StudyResult } from './study';
import type {
  AdminCancellation, AdminMetrics, AdminProfile, ChatReport, ChatReportOutcome, AssistantSource, AssistantStatus, AssistantPhoto, AssistantThread, AssistantHistoryPage, AssistantThreadDetail, AssistantMessage, GuestAssistantInput, GuestAssistantReply, Card, HistoryShare, LearningHistory, LearningSummary, LessonRecord, LessonRecordInput, ReadyTutor, SharedStudentHistory, TutorMaterial, TutorMaterialCreation, Conversation, CreateBookingInput, CreateRequestInput, Dispute, DocumentRejectionReason, Finance, Id, IsoDate, Lesson,
  Message, Notification, Page, PaymentRecord, PayoutSettings, ProblemInput, RequestResponse, Review, Role, ScheduleException,
  Slot, StudentSummary, StudyRequest, Tutor, TutorDocument, TutorFilter, TutorProfileDraft, TutorSummary, User, WeekSchedule,
} from './types';

export interface AccountDeletionReceipt { requestId: string; status: 'pending' }

/**
 * Все обращения фронтенда к бэкенду. Сейчас работает мок (api/mock.ts), реальная реализация — api/http.ts.
 * Рядом с методом указан REST-адрес, по которому его ждёт http-клиент.
 */
export interface Api {
  mode: 'mock' | 'http';
  beginJourney?(product:import('../lib/journey').Product):Promise<void>;
  recordJourneyValue?(event:'profile_view'|'guest_quiz_result'):Promise<void>;
  recordHomepageVisit(source: 'learn' | 'search'): Promise<void>;

  // Авторизация
  me(): Promise<User | null>; // GET /auth/me
  login(email: string, password: string): Promise<User>; // POST /auth/login
  loginWithYandex(): Promise<User>; // POST /auth/yandex
  signup(input: { role: Exclude<Role, 'admin'>; name: string; email: string; password: string; termsVersion: string }): Promise<User>; // POST /auth/signup
  logout(): Promise<void>; // POST /auth/logout
  requestPasswordReset(email: string): Promise<void>; // POST /auth/password-reset
  confirmPasswordReset(token: string, password: string): Promise<void>; // POST /auth/password-reset/confirm (токен из письма)
  resendVerification(): Promise<void>; // POST /auth/verify/resend
  verifyEmail(token: string): Promise<User>; // POST /auth/verify (токен из письма)
  completeOnboarding(input: { forWhom: string; subjects: string[]; goal: string }): Promise<User>; // POST /me/onboarding
  updateMe(input: Partial<Pick<User, 'name' | 'timezone' | 'notifications'>>): Promise<User>; // PATCH /me
  uploadMyPhoto(file: File): Promise<User>; // POST /me/photo
  changePassword(input: { current: string; password: string }): Promise<void>; // POST /me/password
  exportBasicAccount(password: string): Promise<Record<string, unknown>>; // POST /me/data/export
  getAccountDeletionRequest(): Promise<AccountDeletionReceipt | null>; // GET /me/data/delete-request
  requestAccountDeletion(password: string): Promise<AccountDeletionReceipt>; // POST /me/data/delete-request

  // Каталог и анкеты
  listTutors(filter: TutorFilter): Promise<Page<Tutor>>; // GET /tutors
  listFavorites(): Promise<Tutor[]>; // GET /me/favorites
  setFavorite(tutorId: Id, saved: boolean): Promise<void>; // PUT/DELETE /me/favorites/:id
  getTutor(id: Id): Promise<Tutor>; // GET /tutors/:id
  getTutorSlots(id: Id, from: IsoDate, days: number, durationMin?: number, purpose?: { kind?: 'regular' | 'intro'; lessonId?: Id }): Promise<Slot[]>; // GET /tutors/:id/slots
  getTutorReviews(id: Id): Promise<Review[]>; // GET /tutors/:id/reviews

  // Запись и уроки
  createBooking(input: CreateBookingInput): Promise<Lesson>; // POST /bookings
  listLessons(scope: 'upcoming' | 'past'): Promise<Lesson[]>; // GET /me/lessons?scope=
  getLesson(id: Id): Promise<Lesson>; // GET /lessons/:id
  cancelLesson(id: Id, reason: string): Promise<Lesson>; // POST /lessons/:id/cancel
  proposeMove(id: Id, start: IsoDate, allowOverlap?: boolean): Promise<Lesson>; // POST /lessons/:id/move
  answerMove(id: Id, accept: boolean, allowOverlap?: boolean): Promise<Lesson>; // POST /lessons/:id/move/answer
  confirmLesson(id: Id): Promise<Lesson>; // POST /lessons/:id/confirm (репетитор)
  declineLesson(id: Id, reason: string): Promise<Lesson>; // POST /lessons/:id/decline (репетитор)
  markLessonResult(id: Id, result: 'happened' | 'no_show_student' | 'no_show_tutor'): Promise<Lesson>; // POST /lessons/:id/result
  reportProblem(input: ProblemInput): Promise<Dispute>; // POST /lessons/:id/problem
  getDispute(id: Id): Promise<Dispute>; // GET /disputes/:id
  replyDispute(id: Id, text: string): Promise<Dispute>; // POST /disputes/:id/reply

  // Отзывы
  createReview(lessonId: Id, rating: number, text: string): Promise<Review>; // POST /lessons/:id/review
  resubmitReview(lessonId: Id, rating: number, text: string): Promise<Review>; // PATCH /lessons/:id/review
  getReview(id: Id): Promise<Review>; // GET /reviews/:id
  listMyReviews(): Promise<Review[]>; // GET /me/reviews (репетитор: отзывы о нём)
  replyReview(id: Id, text: string): Promise<Review>; // POST /reviews/:id/reply

  // Заявки
  listMyRequests(): Promise<StudyRequest[]>; // GET /me/requests
  createRequest(input: CreateRequestInput): Promise<StudyRequest>; // POST /requests
  getRequest(id: Id): Promise<StudyRequest>; // GET /requests/:id
  renewRequest(id: Id): Promise<StudyRequest>;
  closeRequest(id: Id): Promise<StudyRequest>; // POST /requests/:id/close
  listResponses(requestId: Id): Promise<RequestResponse[]>; // GET /requests/:id/responses
  listOpenRequests(subject?: string | null): Promise<StudyRequest[]>; // GET /requests?status=open
  respondToRequest(requestId: Id, input: { durationMin?: number; price: number; message: string; slots: IsoDate[] }): Promise<RequestResponse>; // POST /requests/:id/responses
  acceptResponse(requestId: Id, responseId: Id): Promise<Conversation>; // POST /requests/:id/responses/:responseId/accept
  listMyResponses(): Promise<(RequestResponse & { request: StudyRequest })[]>; // GET /me/responses

  // Сообщения
  chatAppointment?(id:string,data?:Record<string,unknown>,times?:{minutes:number;week:number}):Promise<import('./types').AppointmentSnapshot>;
  listConversations(): Promise<Conversation[]>; // GET /me/conversations
  openConversation(tutorId: Id): Promise<Conversation>; // POST /conversations
  getConversation(id: Id): Promise<Conversation>; // GET /conversations/:id
  markConversationRead(id: Id, throughMessageId?: Id): Promise<void>;
  listMessages(id: Id, page?: { before?: Id; limit?: number }): Promise<Message[]>; // GET /conversations/:id/messages
  sendMessage(id: Id, text: string, clientRequestId?: string): Promise<Message>; // POST /conversations/:id/messages
  sendPhoto(id: Id, file: File, caption?: string): Promise<Message>; // POST /conversations/:id/messages (multipart: file, text)
  deleteMessage(id: Id, messageId: Id): Promise<void>; // DELETE /conversations/:id/messages/:messageId (только своё сообщение)
  reportConversation(id: Id, reason: string, block: boolean, clientRequestId?: string): Promise<{ id: Id; blocked?: boolean }>; // POST /conversations/:id/report

  // Деньги
  listPayments(): Promise<PaymentRecord[]>; // GET /me/payments
  listCards(): Promise<Card[]>; // GET /me/cards
  addCard(input: { number: string; expiry: string; cvc: string }): Promise<Card>; // POST /me/cards (в проде — виджет провайдера)
  removeCard(id: Id): Promise<void>; // DELETE /me/cards/:id
  savedRequestSearches?(page:number): Promise<import('./types').SavedRequestSearches>;
  changeSavedRequests?(action:import('./types').SavedRequestChange, revision:number): Promise<import('./types').SavedRequestSearches>;
  previewNoticePreference?(product:'pro'|'plus', emailAllowed?:boolean): Promise<{emailAllowed:boolean}>;
  previewHistory?(product: 'pro'|'plus', page: number): Promise<{items:(import('./types').PreviewOrder & {createdAt:string})[]; hasNext:boolean}>;
  previewOrder?(product: 'pro'|'plus', data?: Record<string, unknown>, order?:string): Promise<import('./types').PreviewOrder | null>;
  changePro?(action: import('./types').ProAction, revision: number, price: number, returnOn?: string | null): Promise<import('./types').ProState>;
  switchRole?(role: 'student' | 'tutor'): Promise<import('./types').User>;
  chatReview?(id: Id, input?: { rating: number; text: string }, revise?: boolean): Promise<import('./types').Review | null>;
  getPlacement(): Promise<import('./types').Placement>; // GET /tutor/placement
  observeListing?(event:'impression'|'profile', ids:string[]):Promise<void>;
  listingInsights?():Promise<import('./types').ListingInsights>;
  proMaterials?():Promise<import('./types').ProMaterialShelf>;
  createProMaterial?(input:import('./types').ProMaterialInput):Promise<import('./types').ProMaterialDraft>;
  updateProMaterial?(id:string,body:string):Promise<import('./types').ProMaterialDraft>;
  deleteProMaterial?(id:string):Promise<void>;
  profileStats?():Promise<import('./types').ProfileStats>;
  getFinance(): Promise<Finance>; // GET /tutor/finance
  getPayoutSettings(): Promise<PayoutSettings>; // GET /tutor/payout
  savePayoutSettings(input: { inn: string; cardNumber: string }): Promise<PayoutSettings>; // PUT /tutor/payout

  // Уведомления
  listNotifications(): Promise<Notification[]>; // GET /me/notifications
  markNotificationsRead(): Promise<void>; // POST /me/notifications/read
  markNotificationRead(id: Id): Promise<void>; // POST /me/notifications/:id/read

  // Кабинет репетитора
  getPreviewContacts?(): Promise<import('./types').ContactState>;
  issuePreviewContact?(channel: import('./types').ContactKind, phone?: string): Promise<{challenge:string}>;
  verifyPreviewContact?(channel: import('./types').ContactKind, challenge:string, code:string): Promise<import('./types').ContactState>;
  getMyProfile(): Promise<TutorProfileDraft>; // GET /tutor/profile
  setTutorPaused(paused: boolean): Promise<{ paused: boolean; visible: boolean }>; // PUT /tutor/profile/visibility
  saveMyProfile(patch: Partial<TutorProfileDraft>): Promise<TutorProfileDraft>; // PATCH /tutor/profile
  submitMyProfile(): Promise<TutorProfileDraft>; // POST /tutor/profile/submit
  getWeek(): Promise<WeekSchedule>; // GET /tutor/schedule
  saveWeek(week: WeekSchedule): Promise<WeekSchedule>; // PUT /tutor/schedule
  listExceptions(): Promise<ScheduleException[]>; // GET /tutor/schedule/exceptions
  saveException(item: ScheduleException): Promise<ScheduleException[]>; // PUT /tutor/schedule/exceptions/:date
  deleteException(date: string): Promise<ScheduleException[]>; // DELETE /tutor/schedule/exceptions/:date
  uploadPhoto(file: File): Promise<{ url: string }>; // POST /tutor/photo
  removeDocument(id: Id): Promise<void>;
  replaceDocument(id: Id, file: File): Promise<TutorDocument>; // POST /tutor/documents/:id/replace
  listDocuments(): Promise<TutorDocument[]>; // GET /tutor/documents
  uploadDocument(title: string, file: File): Promise<TutorDocument>; // POST /tutor/documents
  listMyStudents(): Promise<StudentSummary[]>; // GET /tutor/students
  listMyTutors(): Promise<TutorSummary[]>; // GET /me/tutors

  // Помощник
  sendGuestAssistantMessage(input: GuestAssistantInput): Promise<GuestAssistantReply>; // POST /assistant/guest/messages
  assistantStatus(): Promise<AssistantStatus>; // GET /assistant/status
  listAssistantThreads(): Promise<AssistantThread[]>; // GET /assistant/threads (ученик)
  listAssistantHistory(cursor?: string): Promise<AssistantHistoryPage>; // GET /assistant/threads?cursor=...
  createAssistantThread(): Promise<AssistantThreadDetail>; // POST /assistant/threads
  getAssistantThread(id: Id): Promise<AssistantThreadDetail>; // GET /assistant/threads/:id
  deleteAssistantThread(id: Id): Promise<void>; // DELETE /assistant/threads/:id
  listDifficultTopics?():Promise<{id:string;title:string}[]>;
  saveDifficultTopic?(title:string):Promise<{id:string;title:string}>;
  removeDifficultTopic?(id:string):Promise<void>;
  recommendTest?(key:string,slug:string,bundled:boolean):Promise<{id:string}>;
  testRecommendedBy?(key:string,slug:string,ref:string,bundled:boolean):Promise<{id:string;name:string}>;
  chooseStudyHelp?(id: Id, action:'not_understood'|'decline'): Promise<{status:'idle'|'offered'|'declined'}>;
  sendAssistantMessage(id: Id, text: string): Promise<{ messages: AssistantMessage[]; thread: AssistantThread }>; // POST /assistant/threads/:id/messages
  sendAssistantPhoto(id: Id, file: File, text?: string, requestId?: string): Promise<{ id: Id }>; // POST /assistant/threads/:id/photo (202)
  getAssistantPhoto(id: Id, jobId: Id): Promise<AssistantPhoto>; // GET /assistant/threads/:id/photo/:jobId
  createRequestFromAssistant(id: Id): Promise<StudyRequest>; // POST /assistant/threads/:id/request { confirm: true }
  draftLessonPlan(input: { subject: string; topic: string; studentNote?: string; minutes?: number }): Promise<{ text: string; source: AssistantSource }>; // POST /assistant/lesson-plan (репетитор)

  // Учебная история
  getLessonRecord(lessonId: Id): Promise<LessonRecord | null>; // GET /lessons/:id/record (участники занятия)
  saveLessonRecord(lessonId: Id, input: LessonRecordInput): Promise<LessonRecord>; // PUT /lessons/:id/record (репетитор, занятие завершено)
  answerLessonTask(lessonId: Id, text: string): Promise<LessonRecord>; // POST /lessons/:id/record/answer (ученик)
  reviewLessonTask(lessonId: Id, accept: boolean, feedback: string): Promise<LessonRecord>; // POST /lessons/:id/record/review (репетитор)
  saveLessonPlan(lessonId: Id, text: string, share: boolean): Promise<LessonRecord>; // PUT /lessons/:id/plan (репетитор, после проверки текста)
  practice?(action?: Record<string, unknown>): Promise<import('./types').PersonalPractice | null>;
  listStudyResults(): Promise<StudyResult[]>;
  studyAttempts?(page:number):Promise<{items:import('./types').StudyHistoryItem[];hasNext:boolean}>;
  checkStudyResult(subjectKey: string, slug: string, answers: number[], revision?: string, bundled?: boolean, attemptId?:string): Promise<StudyResult>;
  getLearningHistory(subject?: string | null): Promise<LearningHistory>; // GET /me/learning-history
  getLearningSummary(): Promise<LearningSummary>; // GET /me/learning-summary
  listHistoryShares(): Promise<HistoryShare[]>; // GET /me/history-shares
  shareHistory(tutorId: Id, recordIds: Id[]): Promise<HistoryShare>; // POST /me/history-shares
  revokeHistoryShare(id: Id): Promise<void>; // DELETE /me/history-shares/:id
  listSharedHistory(): Promise<SharedStudentHistory[]>; // GET /tutor/shared-history

  // «Готов помочь сейчас», материалы
  getReady(): Promise<{ until: IsoDate | null }>; // GET /tutor/ready
  setReady(minutes: 30 | 60 | 120): Promise<{ until: IsoDate | null }>; // POST /tutor/ready
  clearReady(): Promise<{ until: IsoDate | null }>; // DELETE /tutor/ready
  listReadyTutors(): Promise<ReadyTutor[]>; // GET /ready-tutors
  listMyMaterials(): Promise<TutorMaterial[]>; // GET /tutor/materials
  addMaterial(input: { title: string; subject: string; body: string }, idempotencyKey?: string): Promise<TutorMaterial>; // POST /tutor/materials
  getMaterialCreation(key: string): Promise<TutorMaterialCreation>; // GET /tutor/materials?creationKey=... (read-only receipt)
  removeMaterial(id: Id, withdraw?: boolean): Promise<void>; // DELETE /tutor/materials/:id[?withdraw=1]
  listTutorMaterials(tutorId: Id): Promise<TutorMaterial[]>; // GET /tutors/:id/materials

  // Администратор
  adminChatReports(filter: { id?: Id; status?: 'open' | 'resolved'; cursor?: string }): Promise<{ items: ChatReport[]; nextCursor: string | null }>;
  adminChatReportDecision(id: Id, action: 'assign' | 'resolve', outcome?: ChatReportOutcome): Promise<ChatReport>;
  adminDocuments(cursor?: string): Promise<{ items: (TutorDocument & { tutorName: string })[]; nextCursor: string | null }>;
  previewSupportAccess?():Promise<{canEdit:boolean}>;
  previewSupport?(id:string, data?:Record<string,unknown>):Promise<import('./types').SupportSnapshot>;
  adminMetrics(): Promise<AdminMetrics>; // GET /admin/metrics
  adminCancellations(): Promise<AdminCancellation[]>; // GET /admin/cancellations
  adminDisputes(): Promise<(Dispute & { lesson: Lesson })[]>; // GET /admin/disputes
  adminResolveDispute(id: Id, outcome: 'refund' | 'pay'): Promise<Dispute>; // POST /admin/disputes/:id/resolve
  adminReviewQueue(): Promise<Array<Review & { tutorName?: string }>>; // GET /admin/reviews
  adminModerateReview(id: Id, approve: boolean, note?: string, expectedRevision?: number): Promise<Review>; // POST /admin/reviews/:id
  adminModerateDocument(id: Id, approve: boolean, reason: DocumentRejectionReason | undefined, comment: string | undefined, expectedRevision: number): Promise<TutorDocument>;
  adminProfileQueue(): Promise<AdminProfile[]>; // GET /admin/profiles
  adminModerateProfile(tutorId: Id, approve: boolean, note?: string, expectedSubmittedAt?: IsoDate, expectedDecisionRevision?: string): Promise<TutorProfileDraft>; // POST /admin/profiles/:tutorId
}

/** Ошибка API с понятным пользователю текстом. */
export class ApiError extends Error {
  constructor(message: string, readonly status = 400, readonly code?: string, readonly retryAt?: number) {
    super(message);
  }
}
