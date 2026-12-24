import re
from core.inputs import boolean_input
from chats.models import Conversation
from tutors.placement import visible_tutors
from django.utils import timezone
from rest_framework.response import Response
from core.views import APIView

from core.errors import ApiError
from core.perm import require_role, require_user

from . import services
from .models import Lesson
from .serializers import BookingIn, ProblemIn, ReasonIn, dispute_json, lesson_json


class BookingView(APIView):
    def post(self, request):
        user = require_user(request)
        data = BookingIn(data=request.data)
        data.is_valid(raise_exception=True)
        key = request.headers.get('Idempotency-Key', '')
        if key and not re.fullmatch(r'[A-Za-z0-9._:-]{1,64}', key):
            raise ApiError('Неверный ключ повторного запроса')
        lesson = services.create_booking(user, data.validated_data, key)
        return Response(lesson_json(lesson, user), status=201)


class MyLessonsView(APIView):
    def get(self, request):
        user = require_user(request)
        scope = request.query_params.get('scope', 'upcoming')
        now = timezone.now()
        lessons = list(services.visible_lessons(user).select_related('tutor', 'student', 'review', 'dispute')) if user.active_role != 'admin' else []
        def active(lesson):
            return lesson.status in Lesson.ACTIVE and lesson.end > now

        items = [lesson for lesson in lessons if (active(lesson) if scope == 'upcoming' else not active(lesson))]
        items.sort(key=lambda lesson: lesson.start, reverse=(scope != 'upcoming'))
        return Response([lesson_json(lesson, user) for lesson in items])


class LessonView(APIView):
    def get(self, request, lesson_id):
        user = require_user(request)
        return Response(lesson_json(services.get_lesson(user, lesson_id), user))


class CancelView(APIView):
    def post(self, request, lesson_id):
        user = require_user(request)
        data = ReasonIn(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(lesson_json(services.cancel(user, lesson_id, data.validated_data['reason']), user))


class MoveView(APIView):
    def post(self, request, lesson_id):
        user = require_user(request)
        from rest_framework import serializers
        field = serializers.DateTimeField()
        try:
            start = field.run_validation(request.data.get('start'))
        except serializers.ValidationError:
            raise ApiError('Выберите время') from None
        allow_overlap = boolean_input(request.data, 'allowOverlap') if 'allowOverlap' in request.data else None
        return Response(lesson_json(services.propose_move(user, lesson_id, start, allow_overlap), user))


class MoveAnswerView(APIView):
    def post(self, request, lesson_id):
        user = require_user(request)
        allow_overlap = boolean_input(request.data, 'allowOverlap') if 'allowOverlap' in request.data else None
        return Response(lesson_json(services.answer_move(user, lesson_id, boolean_input(request.data, 'accept'), allow_overlap), user))


class ConfirmView(APIView):
    def post(self, request, lesson_id):
        user = require_role(request, 'tutor')
        return Response(lesson_json(services.confirm(user, lesson_id), user))


class DeclineView(APIView):
    def post(self, request, lesson_id):
        user = require_role(request, 'tutor')
        data = ReasonIn(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(lesson_json(services.decline(user, lesson_id, data.validated_data['reason']), user))


class ResultView(APIView):
    def post(self, request, lesson_id):
        user = require_user(request)
        result = request.data.get('result')
        if result not in ('happened', 'no_show_student', 'no_show_tutor'):
            raise ApiError('Неизвестный итог урока')
        return Response(lesson_json(services.mark_result(user, lesson_id, result), user))


class ProblemView(APIView):
    def post(self, request, lesson_id):
        user = require_role(request, 'student')
        data = ProblemIn(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(dispute_json(services.report_problem(user, lesson_id, **data.validated_data)), status=201)


class DisputeView(APIView):
    def get(self, request, dispute_id):
        return Response(dispute_json(services.get_dispute(require_user(request), dispute_id)))


class DisputeReplyView(APIView):
    def post(self, request, dispute_id):
        user = require_role(request, 'tutor')
        text = str(request.data.get('text', '')).strip()
        if not text:
            raise ApiError('Напишите ответ')
        return Response(dispute_json(services.reply_dispute(user, dispute_id, text[:3000])))


class MyStudentsView(APIView):
    def get(self, request):
        user = require_role(request, 'tutor')
        groups = {}
        for lesson in Lesson.objects.filter(tutor__user=user).select_related('student').order_by('start'):
            groups.setdefault(lesson.student_id, []).append(lesson)
        now = timezone.now()
        out = []
        for student_id, lessons in groups.items():
            upcoming = sorted(lesson.start for lesson in lessons if lesson.start > now and lesson.status in Lesson.ACTIVE)
            from core.utils import iso
            out.append({'id': student_id, 'name': lessons[0].student.name, 'note': lessons[0].subject, 'lessonsCount': sum(1 for lesson in lessons if lesson.status == 'completed'), 'nextLesson': iso(upcoming[0]) if upcoming else None})
        return Response(out)


class MyTutorsView(APIView):
    def get(self, request):
        user = require_role(request, 'student')
        from core.utils import iso
        groups = {}
        for lesson in Lesson.objects.filter(student=user).select_related('tutor').order_by('start'):
            groups.setdefault(lesson.tutor_id, []).append(lesson)
        # A hidden profile does not erase lessons or an existing private chat.
        visible = set(visible_tutors().filter(pk__in=groups).values_list('pk', flat=True))
        chats = dict(Conversation.objects.filter(student=user, tutor_id__in=groups).values_list('tutor_id', 'id'))
        out = []
        for tutor_id, lessons in groups.items():
            done = [lesson for lesson in lessons if lesson.status == 'completed']
            related = done or [lesson for lesson in lessons if lesson.status in Lesson.ACTIVE]
            out.append({
                'tutorId': tutor_id, 'name': lessons[0].tutor.name, 'photo': lessons[0].tutor.photo,
                'subject': lessons[0].subject, 'subjects': sorted({lesson.subject for lesson in related if lesson.subject}),
                'lessonsCount': len(done),
                'lastLesson': iso(done[-1].start) if done else None,
                'profileVisible': tutor_id in visible, 'conversationId': chats.get(tutor_id),
            })
        return Response(out)
