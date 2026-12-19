import hashlib
import json

from django.conf import settings
from django.db.models import F, Q, Value
from rest_framework.response import Response

from core.errors import not_found
from core.expressions import ArrayIncludes
from core.views import PublicAPIView
from tutors.placement import visible_tutors

from .models import StudyTopic


def quiz_revision(quiz):
    # Stable content version so a stale tab cannot record a score for a newer quiz.
    return hashlib.sha256(json.dumps(quiz, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def published_topics():
    topics = StudyTopic.objects.filter(published=True, withdrawn_at__isnull=True).select_related('material')
    return topics if settings.DEBUG else topics.filter(demo=False)


def keys_belonging_to_subjects(keys, subjects, *, published_only):
    if not keys or not subjects:
        return []
    addresses = Q()
    for key in keys:
        subject_key, slug = key.split('/')
        addresses |= Q(subject_key=subject_key, slug=slug)
    topics = published_topics() if published_only else StudyTopic.objects.all()
    matching = {f'{subject_key}/{slug}' for subject_key, slug in topics.filter(
        addresses, material__subject__in=subjects
    ).order_by().values_list('subject_key', 'slug')}
    return [key for key in keys if key in matching]


def summary(topic):
    return {
        'subject': topic.material.subject, 'subjectKey': topic.subject_key,
        'slug': topic.slug, 'title': topic.material.title,
    }


class TopicsView(PublicAPIView):
    def get(self, request):
        return Response([summary(t) for t in published_topics().defer('quiz', 'material__body')])


class TopicView(PublicAPIView):
    def get(self, request, subject_key, slug):
        topic = published_topics().filter(subject_key=subject_key, slug=slug).first()
        if not topic:
            raise not_found('Разбор не найден')
        material = topic.material
        # The reviewed byline belongs to the article. Links are always resolved afresh.
        eligible = visible_tutors().filter(ArrayIncludes(F('subjects'), Value(material.subject)))
        author_id = material.tutor_id if eligible.filter(pk=material.tutor_id).exists() else None
        # Retain this field for older clients, but never filter recommendations by the article's topic.
        # The current UI links to the subject catalog, not to this short compatibility list.
        related = eligible.exclude(pk=material.tutor_id).order_by('sort_order', 'created_at', 'pk')
        response = Response({
            **summary(topic), 'body': material.body, 'quiz': topic.quiz, 'quizRevision': quiz_revision(topic.quiz),
            'author': None if topic.demo else topic.author_credit, 'authorId': author_id,
            'related': list(related.values('id', 'name')[:3]),
        })
        response['Cache-Control'] = 'no-store'
        return response
