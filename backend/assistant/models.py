from django.conf import settings
from django.db import models

from core.ids import ShortIdField


class AssistantThread(models.Model):
    """Один разговор ученика с помощником. Принадлежит только своему владельцу."""
    id = ShortIdField('at')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='assistant_threads')
    title = models.CharField(max_length=120, default='Новый подбор')
    # No automatic offers. A refusal belongs to this conversation, not the account.
    human_help = models.CharField(max_length=10,default='idle')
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


class PhotoJob(models.Model):
    """Фото не хранится в БД: только приватное имя и ссылки на сообщения владельца."""
    id = ShortIdField('ap')
    thread = models.ForeignKey(AssistantThread, on_delete=models.CASCADE, related_name='photos')
    request_id = models.UUIDField()
    question = models.OneToOneField(AssistantMessage, on_delete=models.CASCADE, related_name='+')
    answer = models.OneToOneField(AssistantMessage, on_delete=models.CASCADE, related_name='+', null=True)
    photo_name = models.CharField(max_length=100)
    provider = models.CharField(max_length=20)
    status = models.CharField(max_length=12, default='queued')  # queued, running, done, failed
    attempts = models.PositiveSmallIntegerField(default=0)
    # queued: время следующей попытки; running: конец аренды. У завершённых задач NULL.
    ready_at = models.DateTimeField(null=True, db_index=True)
    expires_at = models.DateTimeField(db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['thread', 'request_id'], name='photo_request_once'),
            models.UniqueConstraint(fields=['thread'], condition=models.Q(ready_at__isnull=False), name='one_active_photo'),
        ]


class RemotePhoto(models.Model):
    """Очистка у провайдера должна пережить удаление разговора и остановку обработчика."""
    file_id = models.CharField(max_length=128, primary_key=True)
    delete_after = models.DateTimeField(db_index=True)
    failures = models.PositiveSmallIntegerField(default=0)


class DifficultTopic(models.Model):
    """A label deliberately entered by the student. No transcript, thread FK or tutor access."""
    id=ShortIdField('st')
    student=models.ForeignKey(settings.AUTH_USER_MODEL,on_delete=models.CASCADE)
    title=models.CharField(max_length=100)
    normalized=models.CharField(max_length=300)
    created_at=models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints=[models.UniqueConstraint(fields=['student','normalized'],name='unique_owned_difficult_topic')]
        ordering=['-created_at','id']
