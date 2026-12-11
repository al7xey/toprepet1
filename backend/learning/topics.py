from django.conf import settings
from django.db.models import F, Value
from rest_framework.response import Response

from core.errors import not_found
from core.expressions import ArrayIncludes
from core.views import PublicAPIView
from tutors.placement import visible_tutors

from .models import StudyTopic


def published_topics():
    topics = StudyTopic.objects.filter(published=True).select_related('material')
    return topics if settings.DEBUG else topics.filter(demo=False)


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
        related = eligible.exclude(pk=material.tutor_id).filter(ArrayIncludes(F('help_topics'), Value(material.title)))
        response = Response({
            **summary(topic), 'body': material.body, 'quiz': topic.quiz,
            'author': None if topic.demo else topic.author_credit, 'authorId': author_id,
            'related': list(related.values('id', 'name')[:3]),
        })
        response['Cache-Control'] = 'no-store'
        return response
