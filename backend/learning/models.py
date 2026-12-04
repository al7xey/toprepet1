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


class Favorite(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='favorites')
    tutor = models.ForeignKey('tutors.Tutor', on_delete=models.CASCADE, related_name='favorited')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [('user', 'tutor')]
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
