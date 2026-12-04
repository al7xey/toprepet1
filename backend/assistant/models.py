from django.conf import settings
from django.db import models

from core.ids import ShortIdField


class AssistantThread(models.Model):
    """Один разговор ученика с помощником. Принадлежит только своему владельцу."""
    id = ShortIdField('at')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='assistant_threads')
    title = models.CharField(max_length=120, default='Новый подбор')
    # Собранные уточнения: subjects, goal, level, difficulty, schedule, budgetMax, awaiting, requestId
    state = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']


class AssistantMessage(models.Model):
    id = ShortIdField('am')
    thread = models.ForeignKey(AssistantThread, on_delete=models.CASCADE, related_name='messages')
    role = models.CharField(max_length=10)  # user | assistant
    text = models.TextField()
    # Только у ответов помощника: source (gigachat | rules), matches [{tutorId, reasons}], draft {...}
    payload = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
