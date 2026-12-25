from django.conf import settings
from core.inputs import boolean_input
from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from rest_framework.response import Response
from django.utils import timezone
from core.views import AdminAPIView as APIView

from core.errors import ApiError, not_found
from core.audit import record
from core.perm import require_role
from core.utils import iso
from lessons import services as lesson_services
from lessons.models import Dispute, Lesson
from lessons.serializers import dispute_json, lesson_json
from notifications.service import notify
from reviews import services as review_services
from reviews.models import Review
from reviews.views import review_json
from tutors.models import Tutor, TutorDocument
from tutors.placement import start_trial
from tutors.serializers import profile_json, document_json
from tutors.versions import decision_revision


class Cancellations(APIView):
    def get(self, request):
        require_role(request, 'admin')
        lessons = Lesson.objects.filter(status='cancelled').select_related('tutor', 'student').order_by('-start')
        return Response([{
            'lessonId': lesson.id, 'tutorName': lesson.tutor.name, 'studentName': lesson.student.name,
            'by': lesson.cancelled_by or 'student', 'reason': lesson.cancel_reason,  # legacy clients
            'at': iso(lesson.start),
            'cancelledBy': lesson.cancelled_by if lesson.cancelled_by in ('student', 'tutor', 'admin') else None,
            'cancelledAt': iso(lesson.cancelled_at) if lesson.cancelled_at is not None else None,
            'late': lesson.start - lesson.cancelled_at < lesson_services.FREE_CANCEL if lesson.cancelled_at is not None else None,
        } for lesson in lessons])


class Disputes(APIView):
    def get(self, request):
        admin = require_role(request, 'admin')
        items = Dispute.objects.select_related('lesson__tutor', 'lesson__student').order_by('-created_at')
        return Response([{**dispute_json(d), 'lesson': lesson_json(d.lesson, admin)} for d in items])


class ResolveDispute(APIView):
    def post(self, request, dispute_id):
        admin = require_role(request, 'admin')
        outcome = request.data.get('outcome')
        if outcome not in ('refund', 'pay'):
            raise ApiError('Выберите решение: вернуть деньги или выплатить репетитору')
        return Response(dispute_json(lesson_services.resolve_dispute(admin, dispute_id, outcome)))


class ReviewQueue(APIView):
    def get(self, request):
        require_role(request, 'admin')
        pending = Review.objects.filter(status='pending').select_related('tutor').order_by('created_at')
        return Response([{**review_json(r), 'tutorName': r.tutor.name} for r in pending])


class ModerateReview(APIView):
    def post(self, request, review_id):
        require_role(request, 'admin')
        return Response(review_json(review_services.moderate(
            review_id, boolean_input(request.data, 'approve'), actor=request.user,
            note=request.data.get('note', ''), expected_revision=request.data.get('expectedRevision'),
        )))


class ProfileQueue(APIView):
    def get(self, request):
        require_role(request, 'admin')
        checking = TutorDocument.objects.filter(tutor=OuterRef('pk'), status='checking')
        tutors = Tutor.objects.annotate(documents_pending=Exists(checking)).filter(Q(status__in=['review', 'published', 'hidden']) | Q(documents_pending=True)).select_related('user').prefetch_related('documents').order_by('-submitted_at', '-created_at')
        return Response([{'tutorId': t.id, 'email': t.user.email if t.user else '', 'submittedAt': iso(t.submitted_at or t.created_at), 'decisionRevision': decision_revision(t), 'profile': profile_json(t), 'documents': [document_json(d, request) for d in t.documents.all()]} for t in tutors])


class ModerateProfile(APIView):
    @transaction.atomic
    def post(self, request, tutor_id):
        require_role(request, 'admin')
        tutor = Tutor.objects.select_for_update().filter(id=tutor_id).first()
        if tutor is None:
            raise not_found('Анкета не найдена')
        if tutor.status not in ['review', 'published', 'hidden']:
            raise ApiError('Анкета ещё не опубликована')
        expected_submitted = request.data.get('expectedSubmittedAt')
        if expected_submitted is not None and expected_submitted != iso(tutor.submitted_at or tutor.created_at):
            raise ApiError('Анкета изменилась. Обновите список и откройте её заново.', 409, 'profile_changed')
        current_version = tutor.versions.first()
        expected_revision = request.data.get('expectedDecisionRevision')
        staged_history = settings.PRO_SANDBOX and tutor.status == 'published' and current_version is not None
        # All staged decisions require the exact private decision revision. A stale
        # second rejection must never fall through into hiding the live listing.
        if (staged_history or expected_revision is not None) and expected_revision != decision_revision(tutor, current_version):
            raise ApiError('Анкета изменилась. Обновите список и откройте её заново.', 409, 'profile_changed')
        approve = boolean_input(request.data, 'approve')
        if staged_history and current_version.state == 'rejected' and approve:
            raise ApiError('Правки уже отклонены. Дождитесь новой версии.', 409, 'profile_changed')
        comment = str(request.data.get('note') or '').strip()
        if not approve and not comment:
            raise ApiError('Напишите, что нужно исправить')
        if settings.PRO_SANDBOX and tutor.status == 'published':
            from tutors.versions import apply
            version = current_version if current_version and current_version.state == 'pending' else None
            if version:
                if approve:
                    apply(tutor, version.data)
                version.state = 'approved' if approve else 'rejected'
                version.note = '' if approve else comment
                version.reviewed_at = timezone.now()
                version.save()
                tutor.moderation_note = '' if approve else comment
                tutor.moderation_reviewed_at = version.reviewed_at
                tutor.save()
                record(request.user, 'profile.version_review', tutor.pk, version.state)
                notify(tutor.user, 'system', 'Правки анкеты одобрены' if approve else 'Правки требуют исправления',
                       'Опубликована новая версия.' if approve else comment, '/tutor/profile')
                return Response(profile_json(tutor))
        initial_review = tutor.status == 'review'
        if approve and settings.PRO_SANDBOX and tutor.status in ('review', 'hidden'):
            from tutors.publication import validate_listing
            validate_listing(tutor)
        tutor.status = 'published' if approve else 'hidden'
        tutor.moderation_note = '' if approve else comment
        tutor.moderation_reviewed_at = timezone.now()
        tutor.save(update_fields=['status', 'moderation_note', 'moderation_reviewed_at'])
        if approve and initial_review:
            start_trial(tutor)
        record(request.user, 'profile.moderate', tutor.pk, tutor.status)
        notify(tutor.user, 'system', 'Анкета опубликована' if approve else 'Анкета скрыта администратором', 'Мы одобрили вашу анкету.' if approve else comment, '/tutor/profile')
        return Response(profile_json(tutor))


class ModerateDocument(APIView):
    def post(self, request, document_id):
        from tutors.documents import moderate_document
        admin = require_role(request, 'admin')
        doc = moderate_document(admin, document_id, boolean_input(request.data, 'approve'),
                                request.data.get('reason', ''), request.data.get('comment', ''),
                                expected_revision=request.data.get('expectedRevision'))
        return Response(document_json(doc, request))


class DocumentQueue(APIView):
    def get(self, request):
        cursor = request.query_params.get('cursor', '')
        if len(cursor) > 40:
            raise ApiError('Неверный курсор')
        query = TutorDocument.objects.filter(status='checking').select_related('tutor').only('id', 'title', 'revision', 'status', 'file', 'rejection_reason', 'rejection_comment', 'tutor__name')
        if cursor:
            query = query.filter(pk__gt=cursor)
        docs = list(query.order_by('pk')[:101])
        return Response({'items': [{**document_json(doc, request), 'tutorName': doc.tutor.name} for doc in docs[:100]], 'nextCursor': docs[99].pk if len(docs) > 100 else None})


class Metrics(APIView):
    """Простые метрики из базы: сколько что есть. Без денег, платежей и оценок знаний."""

    def get(self, request):
        require_role(request, 'admin')
        from datetime import timedelta
        from django.db.models import Count
        from django.utils import timezone
        from accounts.models import User
        from assistant.models import AssistantMessage, AssistantThread
        from learning.models import HistoryShare, LessonRecord, ReadyStatus
        from lessons.models import Lesson
        from requests_board.models import StudyRequest
        from tutors.placement import visible_tutors
        now = timezone.now()
        lesson_start = now - timedelta(days=30)
        lesson_end = now + timedelta(days=30)
        visible = visible_tutors(at=now)
        # A finished search can store matches=[]; it did not actually find anyone.
        matched_threads = AssistantMessage.objects.filter(
            role='assistant', payload__matches__0__isnull=False,
        ).order_by().values('thread_id').distinct()
        lessons = {row['status']: row['n'] for row in Lesson.objects.filter(start__range=(lesson_start, lesson_end)).values('status').annotate(n=Count('id'))}
        tasks = {row['task_status']: row['n'] for row in LessonRecord.objects.exclude(task_status='none').values('task_status').annotate(n=Count('id'))}
        return Response({
            'users': {'students': User.objects.filter(role='student').count(), 'tutors': User.objects.filter(role='tutor').count()},
            'tutors': {'published': visible.count(), 'readyNow': ReadyStatus.objects.filter(tutor__in=visible, until__gt=now).count()},
            'lessonWindow': {'from': iso(lesson_start), 'to': iso(lesson_end)},
            'lessons': {'completed': lessons.get('completed', 0), 'confirmed': lessons.get('confirmed', 0), 'cancelled': lessons.get('cancelled', 0), 'pending': lessons.get('pending', 0)},
            'requests': {'open': StudyRequest.objects.filter(status='open', expires_at__gt=now).count(), 'total': StudyRequest.objects.count()},
            'assistant': {'threads': AssistantThread.objects.count(), 'userMessages': AssistantMessage.objects.filter(role='user').count(),
                          'withMatches': matched_threads.count()},
            'learning': {'records': LessonRecord.objects.exclude(covered='').count(), 'tasks': {k: tasks.get(k, 0) for k in ('assigned', 'submitted', 'checked', 'revision')},
                         'activeShares': HistoryShare.objects.filter(revoked_at__isnull=True).count()},
        })
