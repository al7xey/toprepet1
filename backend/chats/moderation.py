from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.response import Response

from core.audit import record
from core.errors import ApiError, not_found
from core.perm import require_role
from core.utils import iso
from core.views import AdminAPIView
from notifications.service import notify

from .models import ConversationReport

OUTCOMES = {'confirmed': 'Нарушение подтверждено', 'not_confirmed': 'Нарушение не подтверждено'}


def case_json(case, admin):
    return {
        'id': case.id, 'reason': case.reason, 'blocked': case.requested_block,
        'studentName': case.conversation.student.name, 'tutorName': case.conversation.tutor.name,
        'fromRole': ('student' if case.reporter_id == case.conversation.student_id else 'tutor') if case.reporter_id else None,
        'createdAt': iso(case.created_at), 'resolvedAt': iso(case.resolved_at),
        'assigneeName': case.assignee.name if case.assignee else None,
        'assignedToMe': case.assignee_id == admin.id, 'outcome': case.outcome or None,
    }


def selected_cases():
    return ConversationReport.objects.select_related('assignee', 'reporter', 'conversation__student', 'conversation__tutor')


class ReportQueue(AdminAPIView):
    def get(self, request):
        admin = require_role(request, 'admin')
        case_id = request.query_params.get('id', '').strip()
        if len(case_id) > 40:
            raise ApiError('Неверный номер жалобы')
        items = selected_cases()
        if case_id:
            return Response({'items': [case_json(case, admin) for case in items.filter(pk=case_id)], 'nextCursor': None})
        state = request.query_params.get('status', 'open')
        if state not in ('open', 'resolved'):
            raise ApiError('Неверный статус жалобы')
        cursor = request.query_params.get('cursor', '')
        if len(cursor) > 40:
            raise ApiError('Неверный курсор')
        if cursor:
            anchor = ConversationReport.objects.filter(pk=cursor).first()
            if anchor is None:
                raise not_found('Жалоба не найдена')
            items = items.filter(Q(created_at__lt=anchor.created_at) | Q(created_at=anchor.created_at, pk__lt=cursor))
        page = list(items.filter(resolved_at__isnull=state == 'open')[:101])
        return Response({'items': [case_json(case, admin) for case in page[:100]],
                         'nextCursor': page[99].pk if len(page) == 101 else None})


class ReportDecision(AdminAPIView):
    @transaction.atomic
    def post(self, request, report_id):
        admin = require_role(request, 'admin')
        case = selected_cases().select_for_update(of=('self',)).filter(pk=report_id).first()
        if case is None:
            raise not_found('Жалоба не найдена')
        action = request.data.get('action')
        if action not in ('assign', 'resolve'):
            raise ApiError('Выберите действие')
        if case.resolved_at:
            raise ApiError('По жалобе уже принято решение', 409, 'report_resolved')
        if case.assignee_id and case.assignee_id != admin.id and case.assignee.is_active and case.assignee.role == 'admin':
            raise ApiError('Жалобу уже взял другой сотрудник', 409, 'report_assigned')
        if action == 'assign':
            case.assignee = admin
            case.save(update_fields=['assignee'])
            record(admin, 'chat_report.assign', case.pk)
        else:
            if case.assignee_id != admin.id:
                raise ApiError('Сначала возьмите жалобу в работу', 409, 'report_unassigned')
            outcome = request.data.get('outcome')
            if not isinstance(outcome, str) or outcome not in OUTCOMES:
                raise ApiError('Укажите результат проверки')
            case.outcome = outcome
            case.resolved_at = timezone.now()
            case.save(update_fields=['outcome', 'resolved_at'])
            record(admin, 'chat_report.resolve', case.pk, case.outcome)
            notify(case.reporter, 'message', 'Жалоба рассмотрена', f'№ {case.pk}: {OUTCOMES[outcome]}.')
        return Response(case_json(case, admin))
