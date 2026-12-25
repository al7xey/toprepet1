from datetime import timedelta

from django.db import transaction
from django.db.models import Prefetch
from django.http import JsonResponse
from django.utils import timezone
from rest_framework.response import Response

from core.errors import ApiError, forbidden, not_found
from core.models import SecurityEvent
from core.perm import my_tutor, require_role, require_user
from core.utils import iso
from core.views import APIView, PublicAPIView
from lessons.models import Lesson
from notifications.service import notify, notify_admins
from services.contacts import CONTACTS_MESSAGE, has_contacts
from tutors.placement import can_receive_new_contacts, visible_tutors
from tutors.serializers import tutor_json

from .material_creation import create_material, lock_material_owner, lookup_creation, validate_creation_key
from .models import HistoryShare, LessonRecord, ReadyStatus, StudyTopic, TutorMaterial

MAX_TEXT = 3000


def text_field(data, key, required=False, limit=MAX_TEXT) -> str:
    value = data.get(key, '')
    if not isinstance(value, str):
        raise ApiError('Текст должен быть строкой')
    value = value.strip()
    if required and not value:
        raise ApiError('Заполните обязательное поле')
    if len(value) > limit:
        raise ApiError(f'Слишком длинный текст: до {limit} символов')
    return value


def lesson_for(user, lesson_id: str):
    """Занятие, доступное участнику. Чужие занятия выглядят как несуществующие."""
    lesson = Lesson.objects.select_related('tutor', 'student', 'tutor__user').filter(id=lesson_id).first()
    if lesson is None:
        raise not_found('Занятие не найдено')
    is_student = lesson.student_id == user.id
    is_tutor = lesson.tutor.user_id == user.id
    if not (is_student or is_tutor):
        raise not_found('Занятие не найдено')
    return lesson, is_student, is_tutor


def record_json(r: LessonRecord, viewer: str = 'student') -> dict:
    lesson = r.lesson
    plan_visible = viewer == 'tutor' or r.plan_shared
    return {'id': r.id, 'lessonId': lesson.id, 'subject': lesson.subject, 'lessonStart': iso(lesson.start), 'tutorId': lesson.tutor_id, 'tutorName': lesson.tutor.name,
            'covered': r.covered, 'difficulties': r.difficulties, 'nextTask': r.next_task, 'taskStatus': r.task_status,
            'studentAnswer': r.student_answer, 'tutorFeedback': r.tutor_feedback, 'plan': r.plan if plan_visible else '', 'planShared': r.plan_shared, 'updatedAt': iso(r.updated_at)}


def own_record(lesson) -> LessonRecord | None:
    return LessonRecord.objects.select_related('lesson', 'lesson__tutor').filter(lesson=lesson).first()


class LessonRecordView(APIView):
    def get(self, request, lesson_id):
        user = require_user(request)
        lesson, is_student, _ = lesson_for(user, lesson_id)
        record = own_record(lesson)
        if record is None or (not record.covered and not (record.plan and (record.plan_shared or not is_student))):
            return JsonResponse(None, safe=False)
        return Response(record_json(record, 'student' if is_student else 'tutor'))

    @transaction.atomic
    def put(self, request, lesson_id):
        user = require_role(request, 'tutor')
        lesson, _, is_tutor = lesson_for(user, lesson_id)
        if not is_tutor:
            raise forbidden('Итог занятия заполняет его репетитор')
        if lesson.status != 'completed':
            raise ApiError('Итог можно записать после завершённого занятия')
        d = request.data
        covered = text_field(d, 'covered', required=True)
        record, _ = LessonRecord.objects.select_for_update().get_or_create(lesson=lesson)
        record.covered = covered
        record.difficulties = text_field(d, 'difficulties')
        record.next_task = text_field(d, 'nextTask')
        if record.next_task and record.task_status == 'none':
            record.task_status = 'assigned'
        elif not record.next_task:
            record.task_status = 'none'
            record.student_answer = record.tutor_feedback = ''
        record.save()
        notify(lesson.student, 'lesson', 'Итог занятия готов', f'{lesson.tutor.name}: что разобрали и следующее задание', f'/me/lessons/{lesson.id}')
        record.lesson = lesson
        return Response(record_json(record, 'tutor'))


class RecordAnswerView(APIView):
    @transaction.atomic
    def post(self, request, lesson_id):
        user = require_role(request, 'student')
        lesson, is_student, _ = lesson_for(user, lesson_id)
        record = LessonRecord.objects.select_for_update().filter(lesson=lesson).first()
        if not is_student or record is None or not record.next_task:
            raise ApiError('Для этого занятия нет задания')
        if record.task_status not in ('assigned', 'revision', 'submitted'):
            raise ApiError('Задание уже проверено')
        answer = text_field(request.data, 'text', required=True)
        record.student_answer = answer
        record.task_status = 'submitted'
        record.save()
        notify(lesson.tutor.user, 'lesson', 'Ученик ответил на задание', f'{lesson.student.name}: {lesson.subject}', f'/tutor/lessons/{lesson.id}')
        record.lesson = lesson
        return Response(record_json(record))


class RecordReviewView(APIView):
    @transaction.atomic
    def post(self, request, lesson_id):
        user = require_role(request, 'tutor')
        lesson, _, is_tutor = lesson_for(user, lesson_id)
        record = LessonRecord.objects.select_for_update().filter(lesson=lesson).first()
        if not is_tutor or record is None or record.task_status != 'submitted':
            raise ApiError('Нет ответа ученика для проверки')
        accept = request.data.get('accept')
        if not isinstance(accept, bool):
            raise ApiError('Укажите, принято ли задание')
        feedback = text_field(request.data, 'feedback', required=not accept)
        record.tutor_feedback = feedback
        record.task_status = 'checked' if accept else 'revision'
        record.save()
        notify(lesson.student, 'lesson', 'Задание проверено' if accept else 'Задание нужно доработать', f'{lesson.tutor.name}: {lesson.subject}', f'/me/lessons/{lesson.id}')
        record.lesson = lesson
        return Response(record_json(record, 'tutor'))


class LessonPlanSaveView(APIView):
    """Сохраняет план занятия, который репетитор проверил и подтвердил. Ученику он виден только после «Отправить»."""

    @transaction.atomic
    def put(self, request, lesson_id):
        user = require_role(request, 'tutor')
        lesson, _, is_tutor = lesson_for(user, lesson_id)
        if not is_tutor or lesson.status not in ('confirmed', 'completed'):
            raise ApiError('План можно сохранить для подтверждённого или завершённого занятия')
        text = text_field(request.data, 'text', required=True)
        share = request.data.get('share')
        if not isinstance(share, bool):
            raise ApiError('Укажите, показывать ли план ученику')
        record, _ = LessonRecord.objects.select_for_update().get_or_create(lesson=lesson)
        record.plan, record.plan_shared = text, share
        record.save()
        if share:
            notify(lesson.student, 'lesson', 'План занятия', f'{lesson.tutor.name} подготовил план занятия', f'/me/lessons/{lesson.id}')
        record.lesson = lesson
        return Response(record_json(record, 'tutor'))


def student_records(user):
    return LessonRecord.objects.select_related('lesson', 'lesson__tutor').filter(lesson__student=user).exclude(covered='').order_by('-lesson__start')


class LearningHistoryView(APIView):
    def get(self, request):
        user = require_role(request, 'student')
        records = list(student_records(user))
        subjects = sorted({r.lesson.subject for r in records})
        subject = request.query_params.get('subject')
        items = [record_json(r) for r in records if not subject or r.lesson.subject == subject]
        return Response({'subjects': subjects, 'items': items})


class LearningSummaryView(APIView):
    def get(self, request):
        user = require_role(request, 'student')
        lessons = Lesson.objects.filter(student=user, status='completed', kind='regular')
        records = list(student_records(user))
        by_subject: dict[str, dict] = {}
        for lesson in lessons:
            by_subject.setdefault(lesson.subject, {'subject': lesson.subject, 'lessons': 0, 'topics': []})['lessons'] += 1
        for r in records:
            entry = by_subject.setdefault(r.lesson.subject, {'subject': r.lesson.subject, 'lessons': 0, 'topics': []})
            topic = (r.covered.splitlines() or [''])[0][:120]
            if topic and len(entry['topics']) < 3:
                entry['topics'].append(topic)
        counts = {k: 0 for k in ('assigned', 'submitted', 'checked', 'revision')}
        open_tasks = []
        for r in records:
            if r.task_status in counts:
                counts[r.task_status] += 1
            if r.task_status in ('assigned', 'revision'):
                open_tasks.append({'lessonId': r.lesson_id, 'subject': r.lesson.subject, 'nextTask': r.next_task[:200], 'status': r.task_status})
        return Response({'completedLessons': lessons.count(), 'bySubject': sorted(by_subject.values(), key=lambda x: -x['lessons']), 'tasks': counts, 'openTasks': open_tasks[:5],
                         'difficulties': [r.difficulties[:160] for r in records if r.difficulties][:3]})


def share_json(s: HistoryShare) -> dict:
    records = getattr(s, 'record_previews', None)
    if records is None:
        records = s.records.select_related('lesson').order_by('-lesson__start')
    return {'id': s.id, 'tutorId': s.tutor_id, 'tutorName': s.tutor.name, 'tutorPhoto': s.tutor.photo, 'recordIds': [r.id for r in records], 'createdAt': iso(s.created_at),
            'records': [{'id': r.id, 'subject': r.lesson.subject, 'lessonStart': iso(r.lesson.start)} for r in records]}


class HistorySharesView(APIView):
    def get(self, request):
        user = require_role(request, 'student')
        return Response([share_json(s) for s in HistoryShare.objects.filter(student=user, revoked_at__isnull=True).select_related('tutor').prefetch_related(Prefetch('records', queryset=LessonRecord.objects.select_related('lesson').order_by('-lesson__start'), to_attr='record_previews'))])

    @transaction.atomic
    def post(self, request):
        user = require_role(request, 'student')
        tutor = visible_tutors().filter(id=request.data.get('tutorId')).first()
        ids = request.data.get('recordIds')
        if tutor is None:
            raise not_found('Репетитор не найден')
        if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
            raise ApiError('Выберите записи, которые хотите передать')
        records = list(student_records(user).filter(id__in=ids))
        if len(records) != len(set(ids)):
            raise ApiError('Некоторые записи не найдены')
        share = HistoryShare.objects.filter(student=user, tutor=tutor, revoked_at__isnull=True).first() or HistoryShare.objects.create(student=user, tutor=tutor)
        share.records.add(*records)
        notify(tutor.user, 'lesson', 'Ученик поделился историей занятий', user.name, '/tutor/history')
        return Response(share_json(share), status=201)


class HistoryShareRevokeView(APIView):
    def delete(self, request, share_id):
        user = require_role(request, 'student')
        share = HistoryShare.objects.filter(id=share_id, student=user, revoked_at__isnull=True).first()
        if share is None:
            raise not_found('Доступ не найден')
        share.revoked_at = timezone.now()
        share.save(update_fields=['revoked_at'])
        return Response(status=204)


class SharedHistoryView(APIView):
    """Репетитор видит только то, что ученик передал ему и не отозвал. Ответы ученика и чужие комментарии не показываются."""

    def get(self, request):
        tutor = my_tutor(request)
        shares = HistoryShare.objects.filter(tutor=tutor, revoked_at__isnull=True).select_related('student').prefetch_related('records__lesson__tutor')
        result = []
        for s in shares:
            records = sorted(s.records.all(), key=lambda r: r.lesson.start, reverse=True)
            result.append({'shareId': s.id, 'studentId': s.student_id, 'studentName': s.student.name, 'sharedAt': iso(s.created_at),
                           'records': [{'id': r.id, 'subject': r.lesson.subject, 'lessonStart': iso(r.lesson.start), 'tutorName': r.lesson.tutor.name,
                                        'covered': r.covered, 'difficulties': r.difficulties, 'nextTask': r.next_task, 'taskStatus': r.task_status} for r in records]})
        return Response(result)


READY_MINUTES = (30, 60, 120)


class ReadyView(APIView):
    def get(self, request):
        tutor = my_tutor(request)
        ready = ReadyStatus.objects.filter(tutor=tutor, until__gt=timezone.now()).first()
        return Response({'until': iso(ready.until) if ready else None})

    def post(self, request):
        tutor = my_tutor(request)
        if not can_receive_new_contacts(tutor):
            raise ApiError('Для показа нужна опубликованная анкета')
        minutes = request.data.get('minutes')
        if minutes not in READY_MINUTES or isinstance(minutes, bool):
            raise ApiError('Выберите срок: 30, 60 или 120 минут')
        ready, _ = ReadyStatus.objects.update_or_create(tutor=tutor, defaults={'until': timezone.now() + timedelta(minutes=minutes)})
        return Response({'until': iso(ready.until)})

    def delete(self, request):
        ReadyStatus.objects.filter(tutor=my_tutor(request)).delete()
        return Response({'until': None})


class ReadyTutorsView(PublicAPIView):
    def get(self, request):
        now = timezone.now()
        rows = ReadyStatus.objects.filter(until__gt=now, tutor__in=visible_tutors(at=now)).select_related('tutor').order_by('until')
        return Response([{'tutor': tutor_json(r.tutor), 'until': iso(r.until)} for r in rows[:50]])


MATERIAL_CONTACTS_MESSAGE = 'Телефоны, ссылки и мессенджеры в публичных материалах запрещены.'


def material_json(m: TutorMaterial, *, public=False) -> dict:
    # The optional subject is public text too. Keep historical owner data,
    # but do not disclose contacts that older clients could store there.
    subject = '' if public and has_contacts(m.subject) else m.subject
    return {'id': m.id, 'title': m.title, 'subject': subject, 'body': m.body, 'createdAt': iso(m.created_at)}


class MyMaterialsView(APIView):
    def get(self, request):
        tutor = my_tutor(request)
        if 'creationKey' in request.query_params:
            keys = request.query_params.getlist('creationKey')
            key = validate_creation_key(keys[0] if len(keys) == 1 else None)
            status, material = lookup_creation(tutor, key)
            return Response({'status': status, 'material': material_json(material)} if material is not None else {'status': status})
        items = tutor.materials.filter(study_topic__withdrawn_at__isnull=True).select_related('study_topic')
        return Response([{
            **material_json(m), 'publishedTopicUrl': f'/learn/{m.study_topic.subject_key}/{m.study_topic.slug}/'
            if hasattr(m, 'study_topic') and m.study_topic.published else None,
        } for m in items])

    def post(self, request):
        tutor = my_tutor(request)
        title = text_field(request.data, 'title', required=True, limit=120)
        body = text_field(request.data, 'body', required=True, limit=4000)
        subject = text_field(request.data, 'subject', limit=80)
        if has_contacts(title) or has_contacts(body) or has_contacts(subject):
            raise ApiError(MATERIAL_CONTACTS_MESSAGE)
        key = validate_creation_key(request.headers['Idempotency-Key']) if 'Idempotency-Key' in request.headers else None
        material = create_material(tutor, title=title, body=body, subject=subject, key=key)
        return Response(material_json(material), status=201)


class MyMaterialView(APIView):
    @transaction.atomic
    def delete(self, request, material_id):
        tutor = lock_material_owner(my_tutor(request))
        material = TutorMaterial.objects.select_for_update().filter(id=material_id, tutor=tutor).first()
        if material is None:
            raise not_found('Материал не найден')
        topic = StudyTopic.objects.filter(material=material).first()
        if topic is None:
            material.delete()
            return Response(status=204)
        if topic.withdrawn_at is not None:
            return Response(status=204)
        if topic.published and request.query_params.get('withdraw') != '1':
            raise ApiError(f'Подтвердите снятие разбора с /learn/{topic.subject_key}/{topic.slug}/. Его проверенные версии сохранятся.', 409, 'confirm_withdrawal')
        was_published = topic.published
        topic.published = False
        topic.withdrawn_at = timezone.now()
        topic.save(update_fields=['published', 'withdrawn_at'])
        if was_published and not topic.demo:
            self._report_withdrawal(tutor, topic, material.subject)
        return Response(status=204)

    @staticmethod
    def _report_withdrawal(tutor, topic, subject):
        from .management.commands.study_matrix import demo_tutor_ids, is_reviewable
        from .topics import published_topics

        demo = demo_tutor_ids()
        count = sum(is_reviewable(other) for other in published_topics().filter(demo=False, material__subject=subject).exclude(material__tutor_id__in=demo))
        need = max(0, 2 - count) if any(subject in ts for ts in visible_tutors().exclude(pk__in=demo).values_list('subjects', flat=True)) else 0
        SecurityEvent.objects.create(actor=tutor.user, action='study.topic.withdraw', object_id=str(topic.pk), outcome='coverage_gap' if need else 'removed')
        if not need:
            return
        message = f'Разбор /learn/{topic.subject_key}/{topic.slug}/ снят. По предмету «{subject}» не хватает тем: {need}.'
        revision = topic.revisions.filter(reviewer__is_active=True, reviewer__role='admin').select_related('reviewer').last()
        if revision is not None:
            notify(revision.reviewer, 'system', 'Не хватает учебных разборов', message)
        else:
            notify_admins('system', 'Не хватает учебных разборов', message)


class TutorMaterialsView(PublicAPIView):
    def get(self, request, tutor_id):
        tutor = visible_tutors().filter(id=tutor_id).first()
        if tutor is None:
            raise not_found('Анкета не найдена')
        return Response([material_json(m, public=True) for m in tutor.materials.filter(study_topic__withdrawn_at__isnull=True)])
