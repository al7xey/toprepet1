import hashlib
import json
from functools import lru_cache
from pathlib import Path

from django.db import transaction
from rest_framework.response import Response

from core.errors import ApiError, not_found
from core.perm import require_role
from core.utils import iso
from core.views import APIView
from .models import StudyResult
from .topics import published_topics, quiz_revision

@lru_cache(maxsize=1)
def bundled_topics():
    path = Path(__file__).with_name('fixtures') / 'study_examples.json'
    return {(r['subjectKey'], r['slug']): r for r in json.loads(path.read_text(encoding='utf-8'))}


def bundled_quiz_revision(quiz):
    canonical = json.dumps(quiz, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(canonical.encode()).hexdigest()


def result_json(row):
    return {'subjectKey': row.subject_key, 'slug': row.slug, 'subject': row.subject, 'title': row.title,
            'score': row.score, 'total': row.total, 'checkedAt': iso(row.checked_at), 'bundled': row.bundled}


class MyStudyResultsView(APIView):
    def get(self, request):
        student = require_role(request, 'student')
        return Response([result_json(r) for r in StudyResult.objects.filter(student=student)])


class CheckStudyResultView(APIView):
    @transaction.atomic
    def post(self, request, subject_key, slug):
        student = require_role(request, 'student')
        data = request.data if isinstance(request.data, dict) else {}
        bundled = data.get('bundled') is True
        topic = published_topics().filter(subject_key=subject_key, slug=slug).first()
        if bundled:
            included = bundled_topics().get((subject_key, slug))
            if not included:
                raise not_found('Тест не найден')
            quiz = included['quiz']
            revision = bundled_quiz_revision(quiz)
            if topic and topic.quiz == quiz:
                # The same exercise from the catalogue and from the bundle shares one result.
                subject, title = topic.material.subject, topic.material.title
                bundled = False
            else:
                subject, title = included['subject'], included['title']
        else:
            if not topic:
                raise not_found('Разбор не найден')
            quiz = topic.quiz
            revision = quiz_revision(quiz)
            subject, title = topic.material.subject, topic.material.title
        if data.get('revision') != revision:
            raise ApiError('Тест изменился. Обновите страницу и пройдите его ещё раз.', 409)
        answers = data.get('answers')
        if not isinstance(answers, list) or not quiz or len(answers) != len(quiz) or any(
            type(choice) is not int or not 0 <= choice < len(q['options']) for choice, q in zip(answers, quiz, strict=True)
        ):
            raise ApiError('Выберите один вариант для каждого вопроса.')
        from .attempt_history import begin, preserve
        wrong=[i for i,(choice,question) in enumerate(zip(answers,quiz,strict=True)) if choice!=question['correct']]
        key,existing=begin(student,data.get('attemptId'),subject_key,slug,bundled,revision,wrong)
        if existing:return Response(result_json(existing))
        row, _ = StudyResult.objects.update_or_create(student=student, subject_key=subject_key, slug=slug,
                                                     bundled=bundled, defaults={
            'subject': subject, 'title': title, 'total': len(answers),
            'score': sum(choice == q['correct'] for choice, q in zip(answers, quiz, strict=True)),
        })
        preserve(row,key,revision,wrong)
        from chats.journey import mark
        mark(data.get('journeyToken'),'quiz_result',user=student)
        return Response(result_json(row))
