from django.db import transaction
from rest_framework.response import Response

from core.errors import ApiError, not_found
from core.perm import require_role
from core.utils import iso
from core.views import APIView
from .models import StudyResult
from .topics import published_topics, quiz_revision


def result_json(row):
    return {'subjectKey': row.subject_key, 'slug': row.slug, 'subject': row.subject, 'title': row.title,
            'score': row.score, 'total': row.total, 'checkedAt': iso(row.checked_at)}


class MyStudyResultsView(APIView):
    def get(self, request):
        student = require_role(request, 'student')
        return Response([result_json(r) for r in StudyResult.objects.filter(student=student)])


class CheckStudyResultView(APIView):
    @transaction.atomic
    def post(self, request, subject_key, slug):
        student = require_role(request, 'student')
        topic = published_topics().filter(subject_key=subject_key, slug=slug).first()
        if not topic:
            raise not_found('Разбор не найден')
        data = request.data if isinstance(request.data, dict) else {}
        if data.get('revision') != quiz_revision(topic.quiz):
            raise ApiError('Тест изменился. Обновите страницу и пройдите его ещё раз.', 409)
        answers = data.get('answers')
        if not isinstance(answers, list) or not topic.quiz or len(answers) != len(topic.quiz) or any(
            type(choice) is not int or not 0 <= choice < len(q['options']) for choice, q in zip(answers, topic.quiz)
        ):
            raise ApiError('Выберите один вариант для каждого вопроса.')
        row, _ = StudyResult.objects.update_or_create(student=student, subject_key=subject_key, slug=slug, defaults={
            'subject': topic.material.subject, 'title': topic.material.title, 'total': len(answers),
            'score': sum(choice == q['correct'] for choice, q in zip(answers, topic.quiz)),
        })
        return Response(result_json(row))
