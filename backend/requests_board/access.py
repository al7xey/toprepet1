"""One active search outside Plus on the isolated preview."""
from django.conf import settings
from django.utils import timezone

from core.errors import ApiError
from learning.models import PracticePlan
from .models import StudyRequest


def current(student_id, now):
    return StudyRequest.objects.filter(student_id=student_id, status='open', expires_at__gt=now).order_by('-created_at', '-pk')


def available_ids(student_id, now):
    from learning.practice import active
    plan = PracticePlan.objects.filter(student_id=student_id).first()
    if active(plan, now):
        return None
    ids = list(current(student_id, now).values_list('pk', flat=True))
    if plan and plan.preferred_request in ids:
        return {plan.preferred_request}
    return set(ids[:1])


def check_capacity(student):
    if settings.PLUS_PREVIEW and available_ids(student.pk, timezone.now()):
        raise ApiError('Закройте активную заявку или подключите Плюс в профиле. Черновик сохранён.', 409, 'plus_required')
