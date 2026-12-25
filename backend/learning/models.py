from django.conf import settings
from django.db import models

from core.ids import ShortIdField


class LessonRecord(models.Model):
    """Итог занятия: что разобрали, что осталось трудным и следующее задание. Один итог на занятие."""
    TASK_STATUSES = [('none', 'Без задания'), ('assigned', 'Выдано'), ('submitted', 'Сдано'), ('checked', 'Проверено'), ('revision', 'Нужна доработка')]
    id = ShortIdField('lr')
    lesson = models.OneToOneField('lessons.Lesson', on_delete=models.CASCADE, related_name='record')
    covered = models.TextField(blank=True)
    difficulties = models.TextField(blank=True)
    next_task = models.TextField(blank=True)
    task_status = models.CharField(max_length=10, choices=TASK_STATUSES, default='none')
    student_answer = models.TextField(blank=True)
    tutor_feedback = models.TextField(blank=True)
    plan = models.TextField(blank=True)
    plan_shared = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class HistoryShare(models.Model):
    """Решение ученика: показать выбранные записи другому репетитору. Отзывается в любой момент."""
    id = ShortIdField('hs')
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='history_shares')
    tutor = models.ForeignKey('tutors.Tutor', on_delete=models.CASCADE, related_name='history_shares')
    records = models.ManyToManyField(LessonRecord, related_name='shares')
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']


class ReadyStatus(models.Model):
    """«Готов помочь сейчас»: действует до указанного времени и сам выключается."""
    tutor = models.OneToOneField('tutors.Tutor', on_delete=models.CASCADE, related_name='ready')
    until = models.DateTimeField()


class TutorMaterial(models.Model):
    id = ShortIdField('tm')
    tutor = models.ForeignKey('tutors.Tutor', on_delete=models.CASCADE, related_name='materials')
    title = models.CharField(max_length=120)
    subject = models.CharField(max_length=80, blank=True)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class TutorMaterialCreationReceipt(models.Model):
    """One accepted creation per tutor/key; deletion retains the receipt, not the content."""
    tutor = models.ForeignKey('tutors.Tutor', on_delete=models.CASCADE, related_name='material_creation_receipts')
    key = models.CharField(max_length=64)
    payload_hash = models.CharField(max_length=64)
    material = models.ForeignKey(TutorMaterial, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=('tutor', 'key'), name='material_creation_tutor_key_unique')]


class StudyTopic(models.Model):
    """Проверенный разбор: адрес не зависит от заголовка или срока размещения."""
    material = models.OneToOneField(TutorMaterial, on_delete=models.CASCADE, related_name='study_topic')
    subject_key = models.SlugField()
    slug = models.SlugField()
    author_credit = models.CharField(max_length=120)
    reviewed_by = models.CharField(max_length=120)
    quiz = models.JSONField()
    published = models.BooleanField(default=False)
    demo = models.BooleanField(default=False)
    withdrawn_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['material__subject', 'material__title', 'pk']
        constraints = [
            models.UniqueConstraint(fields=('subject_key', 'slug'), name='study_topic_address'),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError
        from .quiz import validate_quiz

        validate_quiz(self.quiz)
        if not self.material_id:
            return
        material = self.material
        if not all(s.strip() for s in (material.subject, material.title, material.body, self.author_credit, self.reviewed_by)):
            raise ValidationError('Нужны предмет, заголовок, разбор, автор и проверяющий.')
        if material.subject not in material.tutor.subjects:
            raise ValidationError('Предмет разбора должен быть в анкете автора.')
        existing = type(self).objects.exclude(pk=self.pk)
        if (existing.filter(subject_key=self.subject_key).exclude(material__subject=material.subject).exists()
                or existing.filter(material__subject=material.subject).exclude(subject_key=self.subject_key).exists()):
            raise ValidationError('Используйте постоянный ключ предмета.')
        if existing.filter(material__subject=material.subject, material__title=material.title).exists():
            raise ValidationError('Эта тема уже есть по предмету.')


class StudyTopicRevision(models.Model):
    """Immutable editorial evidence. Snapshots contain public article fields, not student data."""
    topic = models.ForeignKey(StudyTopic, on_delete=models.CASCADE, related_name='revisions')
    reviewer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    reviewer_label = models.CharField(max_length=120)
    reason = models.CharField(max_length=300)
    snapshot = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['pk']


class StudyResult(models.Model):
    """Last checked result per learner, topic and practice variant. No submitted answers or private messages."""
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    subject_key = models.SlugField()
    slug = models.SlugField()
    subject = models.CharField(max_length=80)
    title = models.CharField(max_length=120)
    score = models.PositiveSmallIntegerField()
    total = models.PositiveSmallIntegerField()
    checked_at = models.DateTimeField(auto_now=True)
    bundled = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=('student', 'subject_key', 'slug', 'bundled'),
                                              name='one_latest_student_study_variant')]
        ordering = ['-checked_at', '-pk']


class PracticePlan(models.Model):
    goal = models.CharField(max_length=160, blank=True)
    target_on = models.DateField(null=True)
    daily_minutes = models.PositiveSmallIntegerField(null=True)
    resume_on = models.DateField(null=True)
    student = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    topic = models.CharField(max_length=180, blank=True)
    revision = models.PositiveIntegerField(default=0)
    trial_end = models.DateTimeField(null=True)
    paid_end = models.DateTimeField(null=True)
    preferred_request = models.CharField(max_length=80, blank=True)


class PracticeAnswer(models.Model):
    plan = models.ForeignKey(PracticePlan, on_delete=models.CASCADE, related_name='attempts')
    topic = models.CharField(max_length=180)
    version = models.CharField(max_length=64)
    position = models.PositiveSmallIntegerField()
    outcome = models.CharField(max_length=10)
    created_at = models.DateTimeField(auto_now_add=True)
    repeat_at = models.DateTimeField(null=True)
    example_key = models.CharField(max_length=64, null=True, blank=True)


class PlusReceipt(models.Model):
    id = ShortIdField('plus')
    plan = models.ForeignKey(PracticePlan, on_delete=models.CASCADE, related_name='receipts')
    revision = models.PositiveIntegerField()
    amount = models.PositiveIntegerField(default=199)
    currency = models.CharField(max_length=3, default='RUB')
    product = models.CharField(max_length=32, default='plus-30-v1')
    created_at = models.DateTimeField(auto_now_add=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()

    class Meta:
        unique_together = [('plan', 'revision')]


class StudyRecommendation(models.Model):
    """A reusable recommendation for a public test; contains no recipient or answer data."""
    id=ShortIdField('qr')
    tutor=models.ForeignKey('tutors.Tutor',on_delete=models.CASCADE)
    subject_key=models.SlugField(max_length=50)
    slug=models.SlugField(max_length=50)
    bundled=models.BooleanField(default=False)
    class Meta:
        constraints=[models.UniqueConstraint(fields=['tutor','subject_key','slug','bundled'],name='one_tutor_topic_recommendation_variant')]


class StudyAttemptRecord(models.Model):
    """Private versioned result. Historical aggregates have no known wrong positions."""
    student=models.ForeignKey(settings.AUTH_USER_MODEL,on_delete=models.CASCADE)
    attempt=models.UUIDField(null=True)
    subject_key=models.SlugField()
    slug=models.SlugField()
    bundled=models.BooleanField(default=False)
    subject=models.CharField(max_length=80)
    title=models.CharField(max_length=120)
    revision=models.CharField(max_length=64,blank=True)
    score=models.PositiveSmallIntegerField()
    total=models.PositiveSmallIntegerField()
    wrong_positions=models.JSONField(null=True)
    checked_at=models.DateTimeField()
    class Meta:
        constraints=[models.UniqueConstraint(fields=['attempt'],condition=models.Q(attempt__isnull=False),name='one_personal_quiz_attempt')]
        ordering=['-checked_at','-pk']
