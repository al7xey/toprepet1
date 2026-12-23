from rest_framework.response import Response
from core.views import APIView, PublicAPIView

from core.errors import not_found
from core.perm import require_role, require_user
from core.utils import iso
from tutors.placement import visible_tutors

from django.db import transaction
from . import services
from .models import Review


def review_json(r) -> dict:
    return {'id': r.id, 'lessonId': r.lesson_id, 'tutorId': r.tutor_id, 'authorName': r.author_name, 'authorNote': r.author_note, 'rating': r.rating,
            'text': r.text, 'status': r.status, 'createdAt': iso(r.created_at), 'reply': r.reply or None,
            'rejectionNote': r.rejection_note or None if r.status == 'rejected' else None, 'revision': r.revision}


class TutorReviewsView(PublicAPIView):
    def get(self, request, tutor_id):
        if not visible_tutors().filter(id=tutor_id).exists():
            raise not_found('Анкета не найдена')
        from django.conf import settings
        rows = Review.objects.filter(tutor_id=tutor_id, status='published').order_by('-created_at','-pk')
        if not settings._LOCAL_AI_PREVIEW:
            return Response([review_json(r) for r in rows])
        from .vote_policy import voice
        from django.db.models import F
        seen = set()
        items=[]
        for r in rows.annotate(la=F('lesson__student_id'),ca=F('conversation__student_id')):
            source='lesson' if r.lesson_id else 'conversation' if r.conversation_id else 'unknown'
            items.append({**review_json(r),'voteStatus':voice(r.la,r.ca,seen),'source':source})
        return Response(items)


class LessonReviewView(APIView):
    def post(self, request, lesson_id):
        user = require_role(request, 'student')
        rating = request.data.get('rating')
        review = services.create_review(user, lesson_id, rating, request.data.get('text', ''))
        return Response(review_json(review), status=201)

    def patch(self, request, lesson_id):
        user = require_role(request, 'student')
        review = services.resubmit_review(user, lesson_id, request.data.get('rating'), request.data.get('text'))
        return Response(review_json(review))


class ReviewView(PublicAPIView):
    def get(self, request, review_id):
        user = require_user(request) if request.user and request.user.is_authenticated else None
        review = Review.objects.select_related('tutor', 'lesson').filter(id=review_id).first()
        allowed = review and (review.status == 'published' or (user and (user.role == 'admin' or (review.lesson.student_id if review.lesson_id else review.conversation.student_id) == user.id)))
        if not allowed:
            raise not_found('Отзыв не найден')
        return Response(review_json(review))


class MyReviewsView(APIView):
    def get(self, request):
        user = require_role(request, 'tutor')
        return Response([review_json(r) for r in Review.objects.filter(tutor__user=user, status='published')])


class ReplyView(APIView):
    def post(self, request, review_id):
        user = require_role(request, 'tutor')
        return Response(review_json(services.reply(user, review_id, str(request.data.get('text', '')))))


class ConversationReviewView(APIView):
    def get(self, request, conversation_id):
        user = require_role(request, 'student')
        from chats.models import Conversation
        chat = Conversation.objects.filter(pk=conversation_id, student=user).first()
        if not chat:
            raise not_found('Диалог не найден')
        from django.db.models import Q
        review = Review.objects.filter(tutor=chat.tutor).filter(
            Q(conversation__student=user) | Q(lesson__student=user),
        ).first()
        return Response(review_json(review) if review else None)

    def post(self, request, conversation_id):
        user = require_role(request, 'student')
        review = services.conversation_review(user, conversation_id, request.data.get('rating'), request.data.get('text'))
        return Response(review_json(review), status=201)

    @transaction.atomic
    def patch(self, request, conversation_id):
        user = require_role(request, 'student')
        review = Review.objects.select_for_update().filter(conversation_id=conversation_id, conversation__student=user).first()
        if not review:
            raise not_found('Отзыв не найден')
        if review.status != 'rejected':
            raise ApiError('Редактировать можно возвращённый отзыв', 409)
        review.text = services.validated_review(request.data.get('rating'), request.data.get('text'))
        review.rating = request.data['rating']
        review.status = 'pending'
        review.rejection_note = ''
        review.revision += 1
        review.save()
        services.notify_admins('review', 'Исправленный отзыв', user.name, '/admin/reviews')
        return Response(review_json(review))
