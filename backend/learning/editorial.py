"""Editorial history for public study content; callers lock the material and topic first."""
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError

from services.contacts import has_contacts


def editor_identity(value, reason):
    reviewer = get_user_model().objects.filter(email__iexact=value.strip(), role='admin', is_active=True, email_verified=True).first()
    if reviewer is None and (not settings.DEBUG or not value.strip()):
        raise ValidationError('Укажите подтверждённый аккаунт редактора (email действующего администратора).')
    label = reviewer.name if reviewer else value.strip()
    if not reason.strip() and not settings.DEBUG:
        raise ValidationError('Укажите основание публикации или восстановления.')
    return reviewer, label[:120], reason.strip()[:300] or 'Редакционная проверка на локальном стенде'


def capture(topic):
    material = topic.material
    return {'author': topic.author_credit, 'subject': material.subject, 'title': material.title, 'body': material.body, 'quiz': topic.quiz}


def validate_public_snapshot(snapshot):
    if any(has_contacts(snapshot[field]) for field in ('author', 'subject', 'title', 'body')):
        raise ValidationError('Уберите контакты из публичных полей.')


def record(topic, identity):
    reviewer, label, reason = identity
    return topic.revisions.create(reviewer=reviewer, reviewer_label=label, reason=reason, snapshot=capture(topic))
