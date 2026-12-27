import { SIGNUP_TERMS_VERSION } from '../lib/signup-terms';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiError, type Api } from './contract';
import { studentPriceOf } from './mock';
import type { Slot, Tutor } from './types';

const HOUR = 3_600_000;

export interface ScenarioContext {
  api: Api;
  /** Токен из письма с подтверждением почты: мок отдаёт любой, настоящий сервер — выданный в письме. */
  verifyToken: (email: string) => Promise<string>;
  /** Токен из письма со сбросом пароля (мок отдаёт любой). */
  resetToken: (email: string) => Promise<string>;
}

/**
 * Общие сценарии правил продукта. Их проходят обе реализации API: мок (`mock.test.ts`) и настоящий сервер (`http.contract.test.ts`),
 * так что поведение бэкенда не расходится с тем, на чём построен фронтенд.
 */
export function defineScenarios(title: string, make: () => ScenarioContext) {
  /** Первое свободное время не раньше чем через 6 часов (чтобы отмена была бесплатной). */
  const freeSlotOf = (api: Api) => async (tutor: Tutor, skip = 0): Promise<Slot> => {
    const slots = await api.getTutorSlots(tutor.id, new Date(Date.now() + 6 * HOUR).toISOString(), 14);
    const found = slots.filter((s) => s.available && new Date(s.start).getTime() > Date.now() + 6 * HOUR)[skip];
    if (!found) throw new Error('нет свободных слотов для теста');
    return found;
  };

  describe(title, () => {
    const { api, resetToken } = make();
    const freeSlot = freeSlotOf(api);
    let tutor: Tutor;
    beforeAll(async () => {
      tutor = (await api.listTutors({ limit: 20 })).items.find((t) => t.id === 'ekaterina-morozova')!;
    });

    it('репетитор видит статус своего размещения отдельно от оплаты уроков', async () => {
      await api.login('ekaterina@toprepet.ru', 'demo');
      const status = await api.getPlacement();
      expect(status).toEqual({
        mode: 'free', published: true, visible: true,
        trialEndsAt: null, endsAt: null, mockPriceRub: null, lastOrder: null,
      });
      await api.logout();
    });

    it('метрики и публичный список не считают скрытого репетитора доступным сейчас', async () => {
      await api.login('ekaterina@toprepet.ru', 'demo');
      await api.setReady(30);
      try {
        expect((await api.listReadyTutors()).some((row) => row.tutor.id === tutor.id)).toBe(true);
        await api.login('admin@toprepet.ru', 'demo');
        const before = (await api.adminMetrics()).tutors;
        expect(before.readyNow).toBe((await api.listReadyTutors()).length);

        await api.login('ekaterina@toprepet.ru', 'demo');
        await api.setTutorPaused(true);
        expect((await api.listReadyTutors()).some((row) => row.tutor.id === tutor.id)).toBe(false);
        await api.login('admin@toprepet.ru', 'demo');
        expect((await api.adminMetrics()).tutors).toEqual({ published: before.published - 1, readyNow: before.readyNow - 1 });
      } finally {
        await api.login('ekaterina@toprepet.ru', 'demo');
        await api.setTutorPaused(false);
        await api.clearReady();
        await api.logout();
      }
    });

    it('цена для ученика равна цене репетитора', () => {
      expect(studentPriceOf(2000)).toBe(2000);
      expect(studentPriceOf(1600)).toBe(1600);
      expect(studentPriceOf(1333)).toBe(1333);
    });

    it('пауза скрывает ссылку на анкету, а не прошлые занятия и чат', async () => {
      await api.login('ekaterina@toprepet.ru', 'demo');
      await api.setTutorPaused(true);
      try {
        await api.login('olga@mail.ru', 'demo');
        await expect(api.getTutor(tutor.id)).rejects.toMatchObject({ status: 404 });
        const row = (await api.listMyTutors()).find((t) => t.tutorId === tutor.id);
        expect(row).toMatchObject({ profileVisible: false, conversationId: 'c-1' });
        expect((await api.getConversation('c-1')).profileVisible).toBe(false);
        expect((await api.listConversations()).find((c) => c.id === 'c-1')?.profileVisible).toBe(false);
      } finally {
        await api.login('ekaterina@toprepet.ru', 'demo');
        await api.setTutorPaused(false);
        await api.logout();
      }
      await api.login('olga@mail.ru', 'demo');
      expect((await api.listMyTutors()).find((t) => t.tutorId === tutor.id)?.profileVisible).toBe(true);
      expect((await api.getConversation('c-1')).profileVisible).toBe(true);
      await api.logout();
    });

    it('прямая запись сразу подтверждается, повтор не добавляет запись или сообщение', async () => {
      await api.login('olga@mail.ru', 'demo');
      const slot = await freeSlot(tutor);
      const input = {
        tutorId: tutor.id, kind: 'regular' as const, subject: tutor.subjects[0], start: slot.start, durationMin: 60,
        expectedPrice: tutor.studentPrice, idempotencyKey: 'contract-instant-booking',
      };
      const chatBefore = (await api.listConversations()).find((c) => c.tutorId === tutor.id);
      const previous = new Set(chatBefore ? (await api.listMessages(chatBefore.id)).map((m) => m.id) : []);
      const lesson = await api.createBooking(input);
      expect(lesson.status).toBe('confirmed');
      expect(lesson.confirmBy).toBeUndefined();
      expect(lesson.payment).toBe('none');
      expect(lesson.price).toBe(tutor.studentPrice);
      expect(lesson.tutorPrice).toBe(lesson.price);
      expect((await api.createBooking(input)).id).toBe(lesson.id);
      await expect(api.createBooking({ ...input, topic: 'Другая запись' })).rejects.toMatchObject({ status: 409, code: 'idempotency_conflict' });

      const studentChat = (await api.listConversations()).find((c) => c.tutorId === tutor.id)!;
      const messages = (await api.listMessages(studentChat.id)).filter((m) => !previous.has(m.id));
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({ authorId: null, kind: 'event', text: expect.stringMatching(/^Запись подтверждена: урок, .* МСК\.$/) });
      const student = await api.me();
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.getLesson(lesson.id)).status).toBe('confirmed');
      const tutorChat = (await api.listConversations()).find((c) => c.studentId === student?.id)!;
      expect(tutorChat.id).toBe(studentChat.id);
      expect((await api.listMessages(tutorChat.id)).filter((m) => !previous.has(m.id))).toEqual(messages);
      await api.login('olga@mail.ru', 'demo');
    });

    it('занятое время второй раз записать нельзя', async () => {
      const slot = await freeSlot(tutor);
      await api.createBooking({ tutorId: tutor.id, kind: 'regular', subject: tutor.subjects[0], start: slot.start, durationMin: 60 });
      await expect(api.createBooking({ tutorId: tutor.id, kind: 'regular', subject: tutor.subjects[0], start: slot.start, durationMin: 60 })).rejects.toBeInstanceOf(ApiError);
    });

    it('бесплатное знакомство: одно на пару, длительность задаёт репетитор', async () => {
      const candidates = (await api.listTutors({ limit: 20 })).items.filter((t) => t.introMinutes > 0);
      let booked: { tutor: Tutor; minutes: number; price: number } | null = null;
      for (const t of candidates) {
        const slot = await freeSlot(t, 0);
        try {
          const intro = await api.createBooking({ tutorId: t.id, kind: 'intro', subject: t.subjects[0], start: slot.start, durationMin: 20 });
          expect(intro.payment).toBe('none');
          booked = { tutor: t, minutes: intro.durationMin, price: intro.price };
          break;
        } catch (e) {
          // с этим репетитором знакомство у ученицы уже есть в тестовых данных — правило сработало
          if (!(e instanceof ApiError) || !/уже было/.test(e.message)) throw e;
        }
      }
      expect(booked).not.toBeNull();
      expect(booked?.price).toBe(0);
      expect(booked?.minutes).toBe(booked?.tutor.introMinutes);
      const again = await freeSlot(booked!.tutor, 3);
      await expect(api.createBooking({ tutorId: booked!.tutor.id, kind: 'intro', subject: booked!.tutor.subjects[0], start: again.start, durationMin: 20 })).rejects.toThrow(/уже было/);
    });

    it('отмена не проводит денежных операций', async () => {
      const slot = await freeSlot(tutor, 5);
      const lesson = await api.createBooking({ tutorId: tutor.id, kind: 'regular', subject: tutor.subjects[0], start: slot.start, durationMin: 60 });
      const cancelled = await api.cancelLesson(lesson.id, 'Не получается');
      expect(cancelled.status).toBe('cancelled');
      expect(cancelled.payment).toBe('none');
    });

    it('старая ожидающая запись подтверждается по прежним правилам без списания', async () => {
      await api.login('ekaterina@toprepet.ru', 'demo');
      const pending = await api.getLesson('l-2');
      expect(pending.status).toBe('pending');
      const confirmed = await api.confirmLesson(pending.id);
      expect(confirmed.status).toBe('confirmed');
      expect(confirmed.payment).toBe(pending.payment);
    });

    it('новый ученик: регистрация без кода, онбординг, запись на знакомство и отмена', async () => {
      const created = await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Мария', email: 'maria.test@mail.ru', password: 'Strong-local-test-42!' });
      expect(created.emailVerified).toBe(true);
      expect(created.onboarded).toBe(false);

      expect((await api.completeOnboarding({ forWhom: 'Для себя', subjects: ['Математика'], goal: 'Экзамен' })).onboarded).toBe(true);
      await expect(api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Мария', email: 'MARIA.test@mail.ru', password: 'Strong-local-test-42!' })).rejects.toThrow(/уже есть/);
      const candidates = (await api.listTutors({ limit: 20 })).items.filter((t) => t.introMinutes > 0);
      const t = candidates[0];
      const slot = await freeSlot(t, 9);
      const intro = await api.createBooking({ tutorId: t.id, kind: 'intro', subject: t.subjects[0], start: slot.start, durationMin: 20 });
      expect(intro.status).toBe('confirmed');
      expect((await api.cancelLesson(intro.id, 'Изменились планы')).status).toBe('cancelled');
      await expect(api.verifyEmail('  ')).rejects.toBeInstanceOf(ApiError);
    });

    it('выгрузка нового аккаунта содержит неизменную квитанцию регистрации, без вымышленной квитанции у демо', async () => {
      await api.login('olga@mail.ru', 'demo');
      const demo = await api.exportBasicAccount('demo');
      expect(demo.signupTerms).toBeNull();
      if (api.mode === 'mock') expect(demo.account).toMatchObject({ registeredAt: null });
      const email = 'signup-receipt@example.invalid';
      const password = 'Strong-local-receipt-42!';
      const registration = { role: 'student' as const, name: 'Тест регистрации', email, password };
      await expect(api.signup({ ...registration, termsVersion: 'invalid-version' })).rejects.toBeInstanceOf(ApiError);
      const beforeSignup = Date.now();
      await api.signup({ ...registration, termsVersion: SIGNUP_TERMS_VERSION });
      const afterSignup = Date.now();

      const first = await api.exportBasicAccount(password);
      expect(first).toMatchObject({
        schemaVersion: 1,
        account: { email, registeredAt: expect.any(String) },
        signupTerms: { version: SIGNUP_TERMS_VERSION, acceptedAt: expect.any(String) },
      });
      const registeredAt = Date.parse((first.account as { registeredAt: string }).registeredAt);
      const acceptedAt = Date.parse((first.signupTerms as { acceptedAt: string }).acceptedAt);
      expect(registeredAt).toBeGreaterThanOrEqual(beforeSignup);
      expect(acceptedAt).toBeGreaterThanOrEqual(registeredAt);
      expect(acceptedAt).toBeLessThanOrEqual(afterSignup);

      await api.logout();
      await api.login(email, password);
      expect(await api.exportBasicAccount(password)).toEqual(first);
      await api.logout();
    });

    it('избранное в выгрузке аккаунта принадлежит только владельцу и не дублируется', async () => {
      await api.login('olga@mail.ru', 'demo');
      await api.setFavorite(tutor.id, true);
      await api.setFavorite(tutor.id, true);
      expect((await api.exportBasicAccount('demo')).favoriteTutorIds).toEqual([tutor.id]);
      await api.logout();
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.exportBasicAccount('demo')).favoriteTutorIds).toEqual([]);
      await expect(api.listFavorites()).rejects.toBeInstanceOf(ApiError);
      await api.logout();
      await api.login('olga@mail.ru', 'demo');
      await api.setFavorite(tutor.id, false);
      expect((await api.exportBasicAccount('demo')).favoriteTutorIds).toEqual([]);
      await api.logout();
    });

    it('номер запроса на удаление восстанавливается только у владельца после повторного входа', async () => {
      const email = 'account-receipt@example.invalid';
      const password = 'Strong-local-receipt-42!';
      await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Проверка номера', email, password });
      expect(await api.getAccountDeletionRequest()).toBeNull();
      const receipt = await api.requestAccountDeletion(password);
      expect(receipt).toMatchObject({ requestId: expect.any(String), status: 'pending' });
      await api.logout();
      await expect(api.getAccountDeletionRequest()).rejects.toBeInstanceOf(ApiError);

      await api.login('ekaterina@toprepet.ru', 'demo');
      expect(await api.getAccountDeletionRequest()).toBeNull();
      await api.logout();
      await api.login(email, password);
      expect(await api.getAccountDeletionRequest()).toEqual(receipt);
      expect(await api.requestAccountDeletion(password)).toEqual(receipt);
      await api.logout();
    });

    it('новый репетитор: черновик, расписание, публикация и запись к нему', async () => {
      const created = await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'tutor', name: 'Ирина', email: 'irina.test@mail.ru', password: 'Strong-local-test-42!' });
      expect(created.tutorId).toBeTruthy();
      const draft = await api.getMyProfile();
      expect(draft.status).toBe('draft');
      expect((await api.listTutors({ limit: 50 })).items.some((t) => t.id === created.tutorId)).toBe(false);
      await expect(api.submitMyProfile()).rejects.toThrow(/Заполните/);
      await api.saveMyProfile({ headline: 'Репетитор по математике', about: 'Преподаю математику десять лет', subjects: ['Математика'], price: 1500, introMinutes: 15 });
      await expect(api.submitMyProfile()).rejects.toThrow(/расписании/);
      await api.saveWeek({ days: [{ weekday: 1, intervals: [{ from: '10:00', to: '14:00' }] }, ...[2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, intervals: [] }))] });
      expect((await api.submitMyProfile()).status).toBe('published');
      expect(await api.getPlacement()).toEqual({
        mode: 'free', published: true, visible: true,
        trialEndsAt: null, endsAt: null, mockPriceRub: null, lastOrder: null,
      });
      expect((await api.listTutors({ limit: 50 })).items.some((t) => t.id === created.tutorId)).toBe(true);
      await api.login('admin@toprepet.ru', 'demo');
      expect((await api.adminProfileQueue()).some((q) => q.tutorId === created.tutorId)).toBe(true);
      await expect(api.adminModerateProfile(created.tutorId as string, false)).rejects.toThrow(/исправить/);
      expect((await api.adminModerateProfile(created.tutorId as string, true)).status).toBe('published');
      const listed = (await api.listTutors({ limit: 50 })).items.find((t) => t.id === created.tutorId);
      expect(listed?.studentPrice).toBe(studentPriceOf(1500));
      expect(listed?.introMinutes).toBe(15);
    });

    it('исключения расписания закрывают и открывают слоты', async () => {
      await api.login('ekaterina@toprepet.ru', 'demo');
      const tutorId = (await api.me())?.tutorId as string;
      // Ищем рабочий день за неделю, чтобы в воскресенье тест не завершался без проверки.
      const start = new Date(Date.now() + 2 * 24 * HOUR).toISOString();
      const available = (await api.getTutorSlots(tutorId, start, 7)).find((slot) => slot.available);
      if (!available) throw new Error('В тестовом расписании нет доступного времени');
      const from = new Date(available.start);
      const slots = await api.getTutorSlots(tutorId, from.toISOString(), 1);
      const key = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(from);
      await api.saveException({ date: key, kind: 'off', intervals: [] });
      expect(await api.getTutorSlots(tutorId, from.toISOString(), 1)).toHaveLength(0);
      await api.deleteException(key);
      expect((await api.getTutorSlots(tutorId, from.toISOString(), 1)).length).toBe(slots.length);
    });

    it('из каталога новый ученик пишет репетитору без заявки, карты и записи', async () => {
      const student = await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Олег', email: 'direct.test@example.com', password: 'Strong-local-test-42!' });
      const profile = await api.getTutor(tutor.id);
      const chat = await api.openConversation(profile.id);
      const sent = await api.sendMessage(chat.id, 'Подскажите, как подготовиться к экзамену?');
      expect(await api.listMyRequests()).toHaveLength(0);
      expect(await api.listLessons('upcoming')).toHaveLength(0);
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.getConversation(chat.id)).studentId).toBe(student.id);
      expect((await api.listMessages(chat.id))[0]).toMatchObject({ id: sent.id, text: sent.text });
    });

    it('повтор отправки возвращает исходное сообщение, новый черновик с тем же текстом создаёт новое', async () => {
      await api.login('olga@mail.ru', 'demo');
      const chat = await api.openConversation(tutor.id);
      const key = crypto.randomUUID();
      const text = 'Предлагаю обсудить тему на уроке.';
      const first = await api.sendMessage(chat.id, text, key);
      expect((await api.sendMessage(chat.id, text, key)).id).toBe(first.id);
      await expect(api.sendMessage(chat.id, 'Другая тема.', key)).rejects.toMatchObject({ status: 409, code: 'idempotency_conflict' });
      const second = await api.sendMessage(chat.id, text, crypto.randomUUID());
      expect(second.id).not.toBe(first.id);
      expect((await api.listMessages(chat.id)).filter((m) => m.text === text).map((m) => m.id)).toEqual([first.id, second.id]);
    });

    it('отклик виден в заявке, только её автор открывает чат, повтор не создаёт дубликат', async () => {
      const credentials = { email: 'requests.test@example.com', password: 'Strong-local-test-42!' };
      await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Маша', ...credentials });
      const item = await api.createRequest({ subjects: ['Английский язык'], customSubject: '', goal: 'ОГЭ', level: '9 класс', budgetMax: null, schedule: [], description: 'Хочу разобраться во временах.' });
      await api.login('ekaterina@toprepet.ru', 'demo');
      const reply = await api.respondToRequest(item.id, { price: 1800, message: 'Давайте разберём примеры.', slots: [] });
      await expect(api.acceptResponse(item.id, reply.id)).rejects.toMatchObject({ status: 403 });
      await api.login('olga@mail.ru', 'demo');
      await expect(api.acceptResponse(item.id, reply.id)).rejects.toMatchObject({ status: 404 });
      await api.login(credentials.email, credentials.password);
      expect((await api.listResponses(item.id))[0]).toMatchObject({ id: reply.id, message: reply.message, status: 'sent' });
      expect(await api.listConversations()).toHaveLength(0);
      const chat = await api.acceptResponse(item.id, reply.id);
      expect((await api.acceptResponse(item.id, reply.id)).id).toBe(chat.id);
      expect(await api.listConversations()).toHaveLength(1);
      expect(await api.listMessages(chat.id)).toHaveLength(0);
      expect((await api.listResponses(item.id))[0].status).toBe('accepted');
      expect((await api.getRequest(item.id)).status).toBe('open');
      expect(await api.listLessons('upcoming')).toHaveLength(0);
      const sent = await api.sendMessage(chat.id, 'Какие примеры можно подготовить?');
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.listMessages(chat.id))[0].id).toBe(sent.id);
    });

    it('заявка: описание обязательно, отклик репетитора, заявка закрывается после подтверждения записи', async () => {
      await api.login('olga@mail.ru', 'demo');
      await expect(api.createRequest({ subjects: ['Математика'], customSubject: '', goal: 'ОГЭ', level: '9 класс', budgetMax: null, schedule: ['Будни вечером'], description: '   ' })).rejects.toThrow(/Опишите задачу/);
      const request = await api.createRequest({ subjects: ['Английский язык'], customSubject: '', goal: 'Разговорный английский', level: 'Взрослый, A2', budgetMax: 2000, schedule: ['Будни вечером'], description: 'Нужна разговорная практика.' });
      expect(request.status).toBe('open');
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.listOpenRequests()).some((r) => r.id === request.id)).toBe(true);
      await expect(api.respondToRequest(request.id, { price: 1500, message: 'Позвоните мне +7 912 345 67 89, всё обсудим', slots: [] })).rejects.toThrow(/запрещены/);
      const slotTime = (await api.getTutorSlots((await api.me())?.tutorId as string, new Date().toISOString(), 14)).find((x) => x.available)?.start as string;
      const response = await api.respondToRequest(request.id, { price: 1500, message: 'Здравствуйте! Начнём с диагностики и составим план занятий.', slots: [slotTime] });
      expect(response.price).toBe(studentPriceOf(1500));
      await expect(api.respondToRequest(request.id, { price: 1500, message: 'Здравствуйте! Ещё один отклик от меня на заявку.', slots: [] })).rejects.toThrow(/уже откликнулись/);
      await api.login('olga@mail.ru', 'demo');
      expect(await api.listResponses(request.id)).toHaveLength(1);
      const previous = await api.openConversation(response.tutorId);
      expect((await api.acceptResponse(request.id, response.id)).id).toBe(previous.id);
      const tutorId = response.tutorId;
      const t = await api.getTutor(tutorId);
      const lesson = await api.createBooking({ tutorId, kind: 'regular', subject: t.subjects[0], start: slotTime, durationMin: 60, requestId: request.id });
      expect(lesson.status).toBe('pending');
      expect(lesson.confirmBy).toBeTruthy();
      expect((await api.getRequest(request.id)).status).toBe('open');
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.confirmLesson(lesson.id)).status).toBe('confirmed');
      await api.login('olga@mail.ru', 'demo');
      expect((await api.getRequest(request.id)).status).toBe('booked');
      expect((await api.listResponses(request.id))[0].status).toBe('accepted');
    });

    it('чужую заявку и чужой диалог открыть нельзя; контакты в чате запрещены; блок закрывает диалог', async () => {
      await api.login('olga@mail.ru', 'demo');
      const chat = await api.openConversation('ekaterina-morozova');
      await expect(api.sendMessage(chat.id, 'Мой телефон 8 (912) 345-67-89')).rejects.toThrow(/запрещены/);
      await expect(api.sendMessage(chat.id, 'Пишите в t.me/someone')).rejects.toThrow(/запрещены/);
      const sent = await api.sendMessage(chat.id, 'Здравствуйте! Есть время в среду?');
      expect(sent.kind).toBe('text');
      await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Пётр', email: 'petr.test@mail.ru', password: 'Strong-local-test-42!' });
      await expect(api.getConversation(chat.id)).rejects.toThrow(/не найден/);
      await expect(api.getRequest('r-1')).rejects.toThrow(/не найдена/);
      await api.login('olga@mail.ru', 'demo');
      await api.reportConversation(chat.id, 'Спам', true);
      await expect(api.sendMessage(chat.id, 'Ещё одно сообщение')).rejects.toThrow(/заблокирован/);
    });

    it('отзыв: одна оценка на урок, публикация после проверки, рейтинг пересчитывается', async () => {
      await api.login('olga@mail.ru', 'demo');
      const review = await api.createReview('l-4', 5, 'Очень понятно объясняет, после урока всё стало ясно.');
      expect(review.status).toBe('pending');
      await expect(api.createReview('l-4', 4, 'Ещё один отзыв на тот же урок')).rejects.toThrow(/уже/);
      await expect(api.createReview('l-1', 4, 'Урок ещё не прошёл')).rejects.toThrow(/после/);
      expect((await api.getTutorReviews(review.tutorId)).some((r) => r.id === review.id)).toBe(false);
      await api.login('admin@toprepet.ru', 'demo');
      expect((await api.adminReviewQueue()).some((r) => r.id === review.id)).toBe(true);
      await api.adminModerateReview(review.id, true);
      expect((await api.getTutorReviews(review.tutorId)).some((r) => r.id === review.id)).toBe(true);
      expect((await api.getTutor(review.tutorId)).rating).toBe(5);
      await api.login('ekaterina@toprepet.ru', 'demo');
      await expect(api.replyReview(review.id, 'Пишите на sample@example.org')).rejects.toThrow(/запрещены/);
      expect((await api.replyReview(review.id, 'Спасибо!')).reply).toBe('Спасибо!');
      await expect(api.replyReview(review.id, 'Повторный ответ')).rejects.toMatchObject({ status: 409, code: 'reply_exists' });
      expect((await api.getReview(review.id)).reply).toBe('Спасибо!');
      expect((await api.getTutorReviews(review.tutorId)).find((r) => r.id === review.id)?.reply).toBe('Спасибо!');
    });

    it('проблема с уроком: спор, ответ репетитора, решение поддержки без движения денег', async () => {
      await api.login('olga@mail.ru', 'demo');
      await expect(api.reportProblem({ lessonId: 'l-5', reason: 'Не было связи', text: 'Давно было' })).rejects.toThrow(/24 часов/);
      const before = (await api.getLesson('l-7')).payment;
      const dispute = await api.reportProblem({ lessonId: 'l-7', reason: 'Не пришёл репетитор', text: 'Ждали 20 минут, никто не вышел на связь.' });
      expect((await api.getLesson('l-7')).status).toBe('disputed');
      await api.login('ekaterina@toprepet.ru', 'demo');
      expect((await api.listNotifications()).some((n) => n.link === `/tutor/disputes/${dispute.id}`)).toBe(true);
      expect((await api.replyDispute(dispute.id, 'Была на связи, ученик не подключился.')).status).toBe('tutor_replied');
      await api.login('admin@toprepet.ru', 'demo');
      expect((await api.adminDisputes()).some((d) => d.id === dispute.id)).toBe(true);
      const result = await api.adminResolveDispute(dispute.id, 'refund');
      expect(result.status).toBe('resolved_refund');
      expect(result.resolution).toContain('согласуйте напрямую');
      await api.login('olga@mail.ru', 'demo');
      expect((await api.getLesson('l-7')).payment).toBe(before);
      expect((await api.listNotifications()).some((n) => n.title === 'Спор решён')).toBe(true);
    });

    it('фото задания: ID без дубля, результат виден только владельцу', async () => {
      await api.login('olga@mail.ru', 'demo');
      const { thread } = await api.createAssistantThread();
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGP8//8/AymAiSTVoxpGNQwpDQBVbQMdPVIhQwAAAABJRU5ErkJggg==', 'base64');
      const file = new File([png], 'task.png', { type: 'image/png' });
      const key = crypto.randomUUID();
      const job = await api.sendAssistantPhoto(thread.id, file, 'Задание', key);
      expect(await api.sendAssistantPhoto(thread.id, file, 'Задание', key)).toEqual(job);
      expect((await api.getAssistantPhoto(thread.id, job.id)).id).toBe(job.id);
      await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Инна', email: 'photo-test@example.com', password: 'Strong-local-test-42!' });
      await expect(api.getAssistantPhoto(thread.id, job.id)).rejects.toMatchObject({ status: 404 });
      await api.login('olga@mail.ru', 'demo');
      await api.deleteAssistantThread(thread.id);
    });

    it('материалы: квитанция добавления одна, проверка только владельцем, удаление не воскрешается', async () => {
      await api.login('ekaterina@toprepet.ru', 'demo');
      const tutorId=(await api.me())?.tutorId as string;
      const input={title:'Синтетический материал договора',subject:'Английский язык',body:'Пример учебного упражнения'};
      const key=crypto.randomUUID();
      expect(await api.getMaterialCreation(key)).toEqual({status:'not_found'});
      await expect(api.addMaterial({...input,subject:'local-audit@example.invalid'},key)).rejects.toMatchObject({status:400});
      expect(await api.getMaterialCreation(key)).toEqual({status:'not_found'});
      const made=await api.addMaterial(input,key);
      expect((await api.addMaterial({...input,title:' '+input.title+' '},key)).id).toBe(made.id);
      expect(await api.getMaterialCreation(key)).toMatchObject({status:'created',material:{id:made.id}});
      expect((await api.listTutorMaterials(tutorId)).filter(item=>item.id===made.id)).toHaveLength(1);
      await expect(api.addMaterial({...input,body:'Другой текст'},key)).rejects.toMatchObject({status:409,code:'idempotency_conflict'});
      await api.login('olga@mail.ru','demo');
      await expect(api.getMaterialCreation(key)).rejects.toMatchObject({status:403});
      await api.login('ekaterina@toprepet.ru','demo');await api.removeMaterial(made.id);
      expect(await api.getMaterialCreation(key)).toEqual({status:'removed'});
      await expect(api.addMaterial(input,key)).rejects.toMatchObject({status:409,code:'material_deleted'});
      expect((await api.listTutorMaterials(tutorId)).filter(item=>item.id===made.id)).toHaveLength(0);
    });

    it('сброс пароля: письмо, новый пароль, вход только с новым', async () => {
      await api.signup({ termsVersion: SIGNUP_TERMS_VERSION, role: 'student', name: 'Дарья', email: 'reset.test@mail.ru', password: 'Strong-local-test-42!' });
      await api.logout();
      await api.requestPasswordReset('reset.test@mail.ru');
      const token = await resetToken('reset.test@mail.ru');
      await expect(api.confirmPasswordReset(token, '')).rejects.toBeInstanceOf(ApiError);
      await api.confirmPasswordReset(token, 'newpassword1');
      await expect(api.login('reset.test@mail.ru', 'Strong-local-test-42!')).rejects.toThrow(/Неверная/);
      expect((await api.login('reset.test@mail.ru', 'newpassword1')).email).toBe('reset.test@mail.ru');
      await api.logout();
      await expect(api.confirmPasswordReset(token, 'another12345')).rejects.toThrow(/устарела/);
    });
  });
}
