from django.conf import settings
from django.db import models
from django.utils import timezone

from core.ids import ShortIdField
from services.private_storage import PrivateDocumentStorage


class Conversation(models.Model):
    id = ShortIdField('c')
    tutor = models.ForeignKey('tutors.Tutor', on_delete=models.CASCADE, related_name='conversations')
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='conversations')
    last_message = models.CharField(max_length=300, blank=True)
    updated_at = models.DateTimeField(auto_now_add=True)
    unread_student = models.PositiveIntegerField(default=0)
    unread_tutor = models.PositiveIntegerField(default=0)
    blocked = models.BooleanField(default=False)
    reports = models.JSONField(default=list)
    student_read_at = models.DateTimeField(null=True, blank=True)
    tutor_read_at = models.DateTimeField(null=True, blank=True)

    # Only explicit student sends and subsequent tutor replies, never opens or system cards.
    entry_source = models.CharField(max_length=7, blank=True)
    first_sent_at = models.DateTimeField(null=True, blank=True)
    first_reply_at = models.DateTimeField(null=True, blank=True)
    first_reply_reminded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = [('tutor', 'student')]
        indexes = [models.Index(fields=['first_sent_at'], name='chat_pending_reply_due',
                                condition=models.Q(blocked=False, first_sent_at__isnull=False,
                                                   first_reply_at__isnull=True, first_reply_reminded_at__isnull=True))]
        ordering = ['-updated_at']


class Message(models.Model):
    id = ShortIdField('m')
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='messages')
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    client_request_id = models.UUIDField(null=True, blank=True)  # Only keyed user sends.
    kind = models.CharField(max_length=6, default='text')
    text = models.TextField(blank=True)
    image = models.CharField(max_length=300, blank=True)
    attachment = models.FileField(upload_to='messages/', storage=PrivateDocumentStorage(), blank=True)
    card = models.JSONField(null=True, blank=True)  # таблица внутри сообщения: {'title': ..., 'rows': [[имя, значение], ...]}
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['at', 'id']
        constraints = [
            models.UniqueConstraint(fields=['conversation', 'author', 'client_request_id'],
                                    condition=models.Q(client_request_id__isnull=False),
                                    name='chat_unique_client_send'),
        ]


class ConversationReport(models.Model):
    """Moderation case; never expose chat contents in the queue."""
    id = ShortIdField('cr')
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='moderation_cases')
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='chat_reports',
    )
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='assigned_chat_reports',
    )
    client_request_id = models.UUIDField(null=True, blank=True)  # Only keyed user report attempts.
    reason = models.CharField(max_length=300)
    requested_block = models.BooleanField(default=False)
    outcome = models.CharField(max_length=16, default='', blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['resolved_at', '-created_at'], name='chat_report_open_idx')]
        constraints = [
            models.UniqueConstraint(fields=['conversation', 'reporter', 'client_request_id'],
                                    condition=models.Q(client_request_id__isnull=False),
                                    name='chat_unique_client_report'),
        ]


class ContactEntryVisit(models.Model):
    """First-party opt-in path count, deliberately unrelated to user/chat records."""
    token_digest = models.CharField(max_length=64, primary_key=True)
    source = models.CharField(max_length=7)
    started_at = models.DateTimeField(db_index=True, auto_now_add=True)
    converted_at = models.DateTimeField(null=True, blank=True)


class ProductVisit(models.Model):
    """Opt-in local cohort. No URL, referrer, device fingerprint, query or content."""
    token_digest = models.CharField(max_length=64, primary_key=True)
    first_product = models.CharField(max_length=10)
    traffic = models.CharField(max_length=12)
    started_at = models.DateTimeField(auto_now_add=True, db_index=True)


class ProductMilestone(models.Model):
    visit = models.ForeignKey(ProductVisit,on_delete=models.CASCADE,related_name='events')
    event = models.CharField(max_length=24)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints=[models.UniqueConstraint(fields=['visit','event'],name='one_journey_milestone_per_visit')]


class FirstStudentProduct(models.Model):
    student = models.OneToOneField(settings.AUTH_USER_MODEL,on_delete=models.CASCADE)
    first_product = models.CharField(max_length=10)
    traffic = models.CharField(max_length=12)
    first_seen = models.DateTimeField(auto_now_add=True)


class ProductContact(models.Model):
    conversation = models.OneToOneField(Conversation,on_delete=models.CASCADE)
    visit = models.ForeignKey(ProductVisit,on_delete=models.CASCADE,related_name='contacts')
    first_product = models.CharField(max_length=10)
    traffic = models.CharField(max_length=12)
    contact_method = models.CharField(max_length=12)


class ChatAppointment(models.Model):
    conversation = models.OneToOneField(Conversation, on_delete=models.CASCADE,related_name='appointment')
    revision = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=12)
    proposer = models.ForeignKey(settings.AUTH_USER_MODEL,on_delete=models.CASCADE)
    subject = models.CharField(max_length=120)
    start = models.DateTimeField()
    duration = models.PositiveSmallIntegerField()
    format = models.CharField(max_length=12)
    price = models.PositiveIntegerField()
    lesson = models.ForeignKey('lessons.Lesson',null=True,on_delete=models.SET_NULL)
