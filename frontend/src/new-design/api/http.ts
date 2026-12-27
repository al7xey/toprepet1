import {clearJourney,currentJourney,journeyPayload,openedChat,choseReply,contactMethod} from '../lib/journey';
import { contactEntry, rememberEntry } from '../lib/contact-entry';
import { clearEntryVisits, entryVisit } from '../lib/entry-visit';
import { optimizeImage } from '../lib/images';
import { ApiError, type AccountDeletionReceipt, type Api } from './contract';
import type { AssistantHistoryPage, AssistantThread, TutorMaterial, TutorMaterialCreation } from './types';

function retryDeadline(header: string | null, now: number): number | undefined {
  if (!header) return;
  const value = header.trim();
  // Retry-After accepts whole seconds or an HTTP date, not arbitrary local dates.
  const at = /^\d+$/u.test(value) ? now + Number(value) * 1000
    : /^[A-Z][a-z]{2}, .+ GMT$/u.test(value) ? Date.parse(value) : NaN;
  return Number.isSafeInteger(at) && at <= 8.64e15 ? Math.max(at, now) : undefined;
}

function materialCreationReceipt(value: unknown): TutorMaterialCreation {
  // An older server may ignore the query and return the normal list. Never
  // interpret a malformed/legacy response as permission to repeat a write.
  if (value && typeof value === 'object' && 'status' in value) {
    if (value.status === 'not_found') return {status:'not_found'};
    if (value.status === 'removed') return {status:'removed'};
    if (value.status === 'created' && 'material' in value && value.material && typeof value.material === 'object') {
      const material = value.material as Partial<TutorMaterial>;
      if (typeof material.id === 'string' && material.id && typeof material.title === 'string' && typeof material.subject === 'string' && typeof material.body === 'string' && typeof material.createdAt === 'string') {
        return { status:'created', material:material as TutorMaterial };
      }
    }
  }
  throw new ApiError('Не удалось проверить результат добавления.', 0);
}

/** Реальный клиент: включается, когда задан VITE_API_URL. Сессия — в httpOnly cookie, поэтому credentials: 'include'. */
/** `fetchImpl` нужен тестам в Node (там нет cookie-хранилища браузера); в приложении используется обычный fetch. */
export function createHttpApi(base: string, fetchImpl: typeof fetch = (...args) => fetch(...args)): Api {
  const request = async <T>(method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>, credentials: RequestCredentials = 'include'): Promise<T> => {
    const isForm = body instanceof FormData;
    const response = await fetchImpl(`${base}${path}`, {
      method,
      credentials,
      headers: { ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders },
      signal: AbortSignal.timeout(30_000),
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(data?.message ?? 'Не удалось выполнить запрос. Попробуйте ещё раз.', response.status, data?.code,
      response.status === 429 ? retryDeadline(response.headers.get('Retry-After'), Date.now()) : undefined);
    return data as T;
  };
  const get = <T>(path: string) => request<T>('GET', path);
  const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {});
  const q = (params: Record<string, unknown>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') search.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value as string | number | boolean));
    const text = search.toString();
    return text ? `?${text}` : '';
  };

  return {
    mode: 'http',
    previewNoticePreference: (product, emailAllowed) => typeof emailAllowed === 'boolean' ? post('/me/preview-period-notices/'+product,{emailAllowed}) : get('/me/preview-period-notices/'+product),
    previewHistory: (product,page) => get('/me/preview-orders/'+product+'/history'+q({page})),
    previewOrder: (product, body, order) => body ? post('/me/preview-orders/' + product, body) : get<import('./types').PreviewOrder | undefined>('/me/preview-orders/' + product + q({order})).then(order => order ?? null),
    async beginJourney(product) {
      const j=currentJourney(product);
      if(j) await post('/local-journeys/start',{token:j.token,product:j.product,traffic:j.traffic}).catch(()=>undefined);
    },
    async recordJourneyValue(event) {
      const j=currentJourney();
      if(j) await post('/local-journeys/start',{token:j.token,product:j.product,traffic:j.traffic})
        .then(()=>post('/local-journeys/value',{token:j.token,event})).catch(()=>undefined);
    },
    async recordHomepageVisit(source) {
      const visitToken = entryVisit(source, true);
      if (visitToken) await post('/contact-entry', { source, visitToken }).catch(() => undefined);
    },
    me: async () => { try { return await get('/auth/me'); } catch (error) { if (error instanceof ApiError && error.status === 401) return null; throw error; } },
    login: (email, password) => post('/auth/login', { email, password }),
    loginWithYandex: () => post('/auth/yandex'),
    signup: (input) => post('/auth/signup', input),
    logout: async () => { await post('/auth/logout'); rememberEntry(); clearEntryVisits(); clearJourney(); },
    requestPasswordReset: (email) => post('/auth/password-reset', { email }),
    confirmPasswordReset: (token, password) => post('/auth/password-reset/confirm', { token, password }),
    resendVerification: () => post('/auth/verify/resend'),
    verifyEmail: (token) => post('/auth/verify', { token }),
    completeOnboarding: (input) => post('/me/onboarding', input),
    updateMe: (input) => request('PATCH', '/me', input),
    uploadMyPhoto: async (file) => { const form = new FormData(); form.set('file', await optimizeImage(file)); return post('/me/photo', form); },
    changePassword: async (input) => { await post('/me/password', input); },
    exportBasicAccount: (password) => post('/me/data/export', { password }),
    getAccountDeletionRequest: async () => (await get<{ request: AccountDeletionReceipt | null }>('/me/data/delete-request')).request,
    requestAccountDeletion: (password) => post('/me/data/delete-request', { password }),

    listTutors: ({ subjects, ...filter }) => {
      const search = new URLSearchParams(q(filter));
      for (const subject of subjects ?? []) search.append('subjects', subject);
      return get(search.size ? `/tutors?${search}` : '/tutors');
    },
    listFavorites: () => get('/me/favorites'),
    setFavorite: (id, saved) => request(saved ? 'PUT' : 'DELETE', `/me/favorites/${encodeURIComponent(id)}`),
    getTutor: (id) => get(`/tutors/${id}`),
    getTutorSlots: (id, from, days, durationMin, purpose) => get(`/tutors/${id}/slots${q({ from, days, durationMin, ...purpose })}`),
    getTutorReviews: (id) => get(`/tutors/${id}/reviews`),

    createBooking: ({ idempotencyKey, ...input }) => request('POST', '/bookings', input, idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined),
    listLessons: (scope) => get(`/me/lessons${q({ scope })}`),
    getLesson: (id) => get(`/lessons/${id}`),
    cancelLesson: (id, reason) => post(`/lessons/${id}/cancel`, { reason }),
    proposeMove: (id, start, allowOverlap) => post(`/lessons/${id}/move`, { start, allowOverlap }),
    answerMove: (id, accept, allowOverlap) => post(`/lessons/${id}/move/answer`, { accept, allowOverlap }),
    confirmLesson: (id) => post(`/lessons/${id}/confirm`),
    declineLesson: (id, reason) => post(`/lessons/${id}/decline`, { reason }),
    markLessonResult: (id, result) => post(`/lessons/${id}/result`, { result }),
    reportProblem: (input) => post(`/lessons/${input.lessonId}/problem`, input),
    getDispute: (id) => get(`/disputes/${id}`),
    replyDispute: (id, text) => post(`/disputes/${id}/reply`, { text }),

    createReview: (lessonId, rating, text) => post(`/lessons/${lessonId}/review`, { rating, text }),
    resubmitReview: (lessonId, rating, text) => request('PATCH', `/lessons/${lessonId}/review`, { rating, text }),
    getReview: (id) => get(`/reviews/${id}`),
    listMyReviews: () => get('/me/reviews'),
    replyReview: (id, text) => post(`/reviews/${id}/reply`, { text }),

    listMyRequests: () => get('/me/requests'),
    createRequest: (input) => post('/requests', {...input,...journeyPayload()}),
    getRequest: (id) => get(`/requests/${id}`),
    renewRequest: (id) => post(`/requests/${id}/renew`),
    closeRequest: (id) => post(`/requests/${id}/close`),
    listResponses: (id) => get(`/requests/${id}/responses`),
    listOpenRequests: (subject) => get(`/requests${q({ status: 'open', subject })}`),
    respondToRequest: (id, input) => post(`/requests/${id}/responses`, input),
    acceptResponse: async (id, responseId) => { const c=await post<import('./types').Conversation>(`/requests/${id}/responses/${responseId}/accept`);if(c?.id)choseReply(c.id);return c; },
    listMyResponses: () => get('/me/responses'),

    chatAppointment:(id,body,times)=>body?post('/conversations/'+encodeURIComponent(id)+'/appointment',body):get('/conversations/'+encodeURIComponent(id)+'/appointment'+q(times??{})),
    listConversations: () => get('/me/conversations'),
    openConversation: async (tutorId) => {const c=await post<import('./types').Conversation>('/conversations', { tutorId });if(c?.id)openedChat(tutorId,c.id);return c;},
    getConversation: (id) => get(`/conversations/${id}`),
    markConversationRead: (id, throughMessageId) => post('/conversations/' + encodeURIComponent(id) + '/read', { throughMessageId }),
    listMessages: (id, page) => get('/conversations/' + encodeURIComponent(id) + '/messages' + q(page ?? {})),
    sendMessage: (id, text, clientRequestId) => {
      const entrySource = contactEntry();
      return post(`/conversations/${id}/messages`, { text, clientRequestId, entrySource, entryVisit: entryVisit(entrySource),...journeyPayload(),contactMethod:contactMethod(id) });
    },
    sendPhoto: async (id, file, caption) => {
      const form = new FormData();
      form.set('file', await optimizeImage(file));
      if (caption) form.set('text', caption);
      const source = contactEntry();
      if (source) form.set('entrySource', source);
      const visit = entryVisit(source);
      if (visit) form.set('entryVisit', visit);
      const j=currentJourney(); if(j)form.set('journeyToken',j.token); const method=contactMethod(id); if(method)form.set('contactMethod',method);
      return post(`/conversations/${id}/messages`, form);
    },
    deleteMessage: (id, messageId) => request('DELETE', `/conversations/${id}/messages/${messageId}`),
    reportConversation: (id, reason, block, clientRequestId) => post(`/conversations/${id}/report`, { reason, block, clientRequestId }),

    listPayments: () => get('/me/payments'),
    listCards: () => get('/me/cards'),
    addCard: (input) => post('/me/cards', input),
    removeCard: (id) => request('DELETE', `/me/cards/${id}`),
    savedRequestSearches: (page) => get('/tutor/saved-searches?page='+page),
    changeSavedRequests: (action,revision) => post('/tutor/saved-searches',{...action,revision}),
    changePro: (action, revision, price, returnOn) => post('/tutor/pro', { action, revision, price, ...(action === 'returnDate' ? { returnOn } : {}) }),
    switchRole: (role) => post('/auth/role', { role }),
    chatReview: (id, input, revise) => input ? request(revise ? 'PATCH' : 'POST', `/conversations/${id}/review`, input) : get(`/conversations/${id}/review`),
    getPlacement: () => get('/tutor/placement'),
    async observeListing(event, ids) {
      const j=currentJourney('catalog');
      if(!j || !ids.length) return;
      try {
        await post('/local-journeys/start',{token:j.token,product:j.product,traffic:j.traffic});
        if (currentJourney()?.token!==j.token) return;
        await post('/tutor-stats/observe',{token:j.token,event,tutorIds:[...new Set(ids)].slice(0,50)});
      } catch { /* Optional observations never block a catalog visit. */ }
    },
    listingInsights:()=>get('/tutor/profile/stats/pro'),
    proMaterials:()=>get('/tutor/pro-materials'),
    createProMaterial:input=>post('/tutor/pro-materials',input),
    updateProMaterial:(id,body)=>request('PATCH','/tutor/pro-materials/'+encodeURIComponent(id),{body}),
    deleteProMaterial:id=>request('DELETE','/tutor/pro-materials/'+encodeURIComponent(id)),
    profileStats:()=>get('/tutor/profile/stats'),
    getFinance: () => get('/tutor/finance'),
    getPayoutSettings: () => get('/tutor/payout'),
    savePayoutSettings: (input) => request('PUT', '/tutor/payout', input),

    listNotifications: () => get('/me/notifications'),
    markNotificationsRead: () => post('/me/notifications/read'),
    markNotificationRead: (id) => post(`/me/notifications/${id}/read`),

    getPreviewContacts: () => get('/tutor/profile/contacts'),
    issuePreviewContact: (channel, phone) => post('/tutor/profile/contacts', {action:'issue',channel,phone}),
    verifyPreviewContact: (channel, challenge, code) => post('/tutor/profile/contacts', {action:'verify',channel,challenge,code}),
    getMyProfile: () => get('/tutor/profile'),
    setTutorPaused: (paused) => request('PUT', '/tutor/profile/visibility', { paused }),
    saveMyProfile: (patch) => request('PATCH', '/tutor/profile', patch),
    submitMyProfile: () => post('/tutor/profile/submit'),
    getWeek: () => get('/tutor/schedule'),
    saveWeek: (week) => request('PUT', '/tutor/schedule', week),
    listExceptions: () => get('/tutor/schedule/exceptions'),
    saveException: (item) => request('PUT', `/tutor/schedule/exceptions/${item.date}`, item),
    deleteException: (date) => request('DELETE', `/tutor/schedule/exceptions/${date}`),
    uploadPhoto: async (file) => { const form = new FormData(); form.set('file', await optimizeImage(file)); return post('/tutor/photo', form); },
    removeDocument: (id) => request('DELETE', `/tutor/documents/${encodeURIComponent(id)}`),
    listDocuments: () => get('/tutor/documents'),
    replaceDocument: (id, file) => {
      const form = new FormData();
      form.set('file', file);
      return post(`/tutor/documents/${id}/replace`, form);
    },
    uploadDocument: (title, file) => { const form = new FormData(); form.set('title', title); form.set('file', file); return post('/tutor/documents', form); },
    listMyStudents: () => get('/tutor/students'),
    listMyTutors: () => get('/me/tutors'),

    getLessonRecord: (lessonId) => get(`/lessons/${encodeURIComponent(lessonId)}/record`),
    saveLessonRecord: (lessonId, input) => request('PUT', `/lessons/${encodeURIComponent(lessonId)}/record`, input),
    answerLessonTask: (lessonId, text) => post(`/lessons/${encodeURIComponent(lessonId)}/record/answer`, { text }),
    reviewLessonTask: (lessonId, accept, feedback) => post(`/lessons/${encodeURIComponent(lessonId)}/record/review`, { accept, feedback }),
    saveLessonPlan: (lessonId, text, share) => request('PUT', `/lessons/${encodeURIComponent(lessonId)}/plan`, { text, share }),
    practice: (action) => action ? post('/me/practice', action) : get('/me/practice'),
    listStudyResults: () => get('/me/study-results'),
    studyAttempts:(page)=>get('/me/study-attempts'+q({page})),
    checkStudyResult: (subject, slug, answers, revision, bundled,attemptId) => post(`/me/study-results/${encodeURIComponent(subject)}/${encodeURIComponent(slug)}`, { answers, revision, ...(attemptId?{attemptId}:{}), ...journeyPayload(), ...(bundled ? { bundled: true } : {}) }),
    getLearningHistory: (subject) => get(`/me/learning-history${q({ subject })}`),
    getLearningSummary: () => get('/me/learning-summary'),
    listHistoryShares: () => get('/me/history-shares'),
    shareHistory: (tutorId, recordIds) => post('/me/history-shares', { tutorId, recordIds }),
    revokeHistoryShare: (id) => request('DELETE', `/me/history-shares/${encodeURIComponent(id)}`),
    listSharedHistory: () => get('/tutor/shared-history'),

    getReady: () => get('/tutor/ready'),
    setReady: (minutes) => post('/tutor/ready', { minutes }),
    clearReady: () => request('DELETE', '/tutor/ready'),
    listReadyTutors: () => get('/ready-tutors'),
    listMyMaterials: () => get('/tutor/materials'),
    addMaterial: (input, key) => request('POST', '/tutor/materials', input, key === undefined ? undefined : { 'Idempotency-Key': key }),
    getMaterialCreation: (key) => get<unknown>('/tutor/materials' + q({creationKey:key})).then(materialCreationReceipt),
    removeMaterial: (id, withdraw) => request('DELETE', `/tutor/materials/${encodeURIComponent(id)}${withdraw ? '?withdraw=1' : ''}`),
    listTutorMaterials: (tutorId) => get(`/tutors/${encodeURIComponent(tutorId)}/materials`),

    sendGuestAssistantMessage: (input) => request('POST', '/assistant/guest/messages', {...input,...journeyPayload()}, undefined, 'omit'),
    assistantStatus: () => get('/assistant/status'),
    listAssistantThreads: () => get('/assistant/threads'),
    listAssistantHistory: async (cursor = '') => {
      const page = await get<AssistantHistoryPage | AssistantThread[]>('/assistant/threads?cursor=' + encodeURIComponent(cursor));
      // Older API deployments ignore the query; keep the latest page usable until they update.
      return Array.isArray(page) ? { items: page, nextCursor: null } : page;
    },
    createAssistantThread: () => post('/assistant/threads'),
    getAssistantThread: (id) => get(`/assistant/threads/${encodeURIComponent(id)}`),
    deleteAssistantThread: (id) => request('DELETE', `/assistant/threads/${encodeURIComponent(id)}`),
    listDifficultTopics:()=>get('/assistant/study-topics'),
    saveDifficultTopic:title=>post('/assistant/study-topics',{title}),
    removeDifficultTopic:id=>request('DELETE','/assistant/study-topics/'+encodeURIComponent(id)),
    recommendTest:(key,slug,bundled)=>post('/learn/'+encodeURIComponent(key)+'/'+encodeURIComponent(slug)+'/recommendation',{bundled}),
    testRecommendedBy:(key,slug,ref,bundled)=>get('/learn/'+encodeURIComponent(key)+'/'+encodeURIComponent(slug)+'/recommendation/'+encodeURIComponent(ref)+(bundled?'?variant=library':'')),
    chooseStudyHelp:(id,action)=>post('/assistant/threads/'+encodeURIComponent(id)+'/study-help',{action}),
    sendAssistantMessage: (id, text) => post(`/assistant/threads/${encodeURIComponent(id)}/messages`, { text,...journeyPayload() }),
    sendAssistantPhoto: async (id, file, text, requestId = crypto.randomUUID()) => {
      const form = new FormData();
      form.set('file', await optimizeImage(file));
      if (text) form.set('text', text);
      const submit = () => request<{ id: string }>('POST', `/assistant/threads/${encodeURIComponent(id)}/photo`, form, { 'Idempotency-Key': requestId });
      try {
        return await submit();
      } catch (error) {
        // The server may already have the photo even if the response was lost.
        if (error instanceof ApiError) throw error;
        return submit();
      }
    },
    getAssistantPhoto: (id, jobId) => get(`/assistant/threads/${encodeURIComponent(id)}/photo/${encodeURIComponent(jobId)}`),
    createRequestFromAssistant: (id) => post(`/assistant/threads/${encodeURIComponent(id)}/request`, { confirm: true }),
    draftLessonPlan: (input) => post('/assistant/lesson-plan', input),

    previewSupportAccess:()=>get('/admin/preview-subscriptions'),
    previewSupport:(id,data)=>data?post('/admin/preview-subscriptions/'+encodeURIComponent(id),data):get('/admin/preview-subscriptions/'+encodeURIComponent(id)),
    adminMetrics: () => get('/admin/metrics'),
    adminCancellations: () => get('/admin/cancellations'),
    adminDisputes: () => get('/admin/disputes'),
    adminResolveDispute: (id, outcome) => post(`/admin/disputes/${id}/resolve`, { outcome }),
    adminReviewQueue: () => get('/admin/reviews'),
    adminModerateReview: (id, approve, note, expectedRevision) => post(`/admin/reviews/${id}`, { approve, note, expectedRevision }),
    adminModerateDocument: (id, approve, reason, comment, expectedRevision) => post('/admin/documents/' + encodeURIComponent(id), { approve, reason, comment, expectedRevision }),
    adminDocuments: (cursor) => get('/admin/documents' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '')),
    adminChatReports: (filter) => get(`/admin/chat-reports${q(filter)}`),
    adminChatReportDecision: (id, action, outcome) => post(`/admin/chat-reports/${id}`, { action, outcome }),
    adminProfileQueue: () => get('/admin/profiles'),
    adminModerateProfile: (tutorId, approve, note, expectedSubmittedAt, expectedDecisionRevision) => post(`/admin/profiles/${tutorId}`, { approve, note, expectedSubmittedAt, expectedDecisionRevision }),
  };
}
