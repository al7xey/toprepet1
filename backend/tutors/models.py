from django.conf import settings
from django.db import models

from core.ids import ShortIdField
from services.private_storage import PrivateDocumentStorage


def student_price(price: int) -> int:
    """Цена для ученика = цена репетитора + 10 %, округление «от половины вверх» (как Math.round во фронтенде)."""
    return price if settings.DIRECT_LESSON_PAYMENTS else (price * 11 + 5) // 10


class Tutor(models.Model):
    STATUSES = [('draft', 'Черновик'), ('review', 'На проверке'), ('published', 'Опубликована'), ('hidden', 'Скрыта')]

    id = ShortIdField('t')
    user = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='tutor')
    name = models.CharField(max_length=120)
    photo = models.CharField(max_length=500, blank=True)
    photo_srcset = models.TextField(blank=True)
    headline = models.CharField(max_length=200, blank=True)
    subjects = models.JSONField(default=list)
    card_subjects = models.CharField(max_length=200, blank=True)
    help_topics = models.JSONField(default=list)
    study_topic_keys = models.JSONField(default=list, blank=True)
    experience = models.CharField(max_length=200, blank=True)
    intro = models.TextField(blank=True)
    approach = models.TextField(blank=True)
    achievements = models.JSONField(default=list)
    levels = models.JSONField(default=list)
    price = models.PositiveIntegerField(default=0)
    intro_minutes = models.PositiveIntegerField(default=0)
    durations = models.JSONField(default=list)
    status = models.CharField(max_length=10, choices=STATUSES, default='draft')
    lesson_format = models.CharField(max_length=10, blank=True)
    owner_paused = models.BooleanField(default=False)
    moderation_note = models.TextField(blank=True)
    moderation_reviewed_at = models.DateTimeField(null=True, blank=True)
    timezone = models.CharField(max_length=64, default='Europe/Moscow')
    week = models.JSONField(default=list)
    rating = models.DecimalField(max_digits=2, decimal_places=1, null=True, blank=True)
    reviews_count = models.PositiveIntegerField(default=0)
    sort_order = models.PositiveIntegerField(default=1000)
    submitted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'created_at']

    @property
    def student_price(self) -> int:
        return student_price(self.price)


    @property
    def moderation_pending(self) -> bool:
        if self.status == 'review':
            return True
        return bool(self.status == 'published' and (
            self.moderation_reviewed_at is None or (
                self.submitted_at and self.submitted_at > self.moderation_reviewed_at
            )
        ))


class ScheduleException(models.Model):
    tutor = models.ForeignKey(Tutor, on_delete=models.CASCADE, related_name='exceptions')
    date = models.DateField()
    kind = models.CharField(max_length=7, choices=[('off', 'off'), ('extra', 'extra'), ('replace', 'replace')])
    intervals = models.JSONField(default=list)

    class Meta:
        unique_together = [('tutor', 'date')]
        ordering = ['date']


class TutorDocument(models.Model):
    id = ShortIdField('d')
    revision = models.PositiveIntegerField(default=1)
    tutor = models.ForeignKey(Tutor, on_delete=models.CASCADE, related_name='documents')
    title = models.CharField(max_length=200)
    file = models.FileField(upload_to='documents/', storage=PrivateDocumentStorage(), null=True, blank=True, db_index=True)
    status = models.CharField(max_length=10, default='checking')
    rejection_reason = models.CharField(max_length=24, blank=True)
    rejection_comment = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        indexes = [models.Index(fields=['id'], condition=models.Q(status='checking'), name='tutor_doc_pending_idx')]


class DocumentFileDeletion(models.Model):
    """Durable private-file cleanup; independent from the deleted document row."""
    name = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)


class TutorPlacement(models.Model):
    """Отдельно от статуса модерации. Один пробный срок на анкету."""
    tutor = models.OneToOneField(Tutor, on_delete=models.CASCADE, related_name='placement')
    trial_started_at = models.DateTimeField()
    trial_ends_at = models.DateTimeField()
    paid_until = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(trial_ends_at__gt=models.F('trial_started_at')),
                name='positive_tutor_trial',
            ),
            models.CheckConstraint(
                condition=models.Q(paid_until__isnull=True) | models.Q(paid_until__gt=models.F('trial_ends_at')),
                name='payment_extends_trial',
            ),
        ]


class ProfileVersion(models.Model):
    tutor = models.ForeignKey(Tutor, on_delete=models.CASCADE, related_name='versions')
    data = models.JSONField()
    state = models.CharField(max_length=12, default='pending')
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ['-pk']


class PreviewContactProof(models.Model):
    # Synthetic local proof only; never a live identity or mailbox verification.
    tutor = models.ForeignKey(Tutor, on_delete=models.CASCADE)
    channel = models.CharField(max_length=5)
    recipient = models.CharField(max_length=64)
    challenge = models.UUIDField(unique=True)
    issued_at = models.DateTimeField()
    code_digest = models.CharField(max_length=64, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    verified = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tutor', 'channel'],name='one_preview_proof_per_channel')]


class CatalogObservation(models.Model):
    # Explicit local start, never backfilled from currently visible profiles.
    started_at=models.DateTimeField()
    uncertain_at=models.DateTimeField(null=True)


class CatalogExposure(models.Model):
    # No name, contact information, query, price, message or public profile ID.
    tutor_key=models.CharField(max_length=64)
    opened_at=models.DateTimeField(db_index=True)
    closed_at=models.DateTimeField(null=True,db_index=True)

    class Meta:
        constraints=[models.UniqueConstraint(fields=['tutor_key'],condition=models.Q(closed_at__isnull=True),name='at_most_one_open_catalog_interval')]


class TutorListingVisit(models.Model):
    """Deduplicated consented observation, removed with its 30-day ProductVisit.

    Neither a viewer/student ID nor message data is stored here. A visit can see
    the same listing many times without inflating the funnel.
    """
    tutor = models.ForeignKey(Tutor, on_delete=models.CASCADE)
    visit = models.ForeignKey('chats.ProductVisit', on_delete=models.CASCADE)
    impression_at = models.DateTimeField(null=True)
    profile_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['tutor', 'visit'], name='one_listing_per_consented_visit'),
        ]

# Register the private Pro draft; it is not a public tutor material.
from .pro_material_model import ProMaterialDraft  # noqa: E402,F401


class SavedTutor(models.Model):
    """Private shortlist, independent of lessons, messaging and placement."""
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    tutor = models.ForeignKey(Tutor, on_delete=models.CASCADE, related_name='bookmarks')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=('student', 'tutor'), name='unique_student_saved_tutor')]
