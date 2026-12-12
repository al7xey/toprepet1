import json

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from learning.editorial import capture, editor_identity, record, validate_public_snapshot
from learning.models import StudyTopic, TutorMaterial


class Command(BaseCommand):
    help = 'Посмотреть проверенные версии разбора или восстановить выбранную версию без смены адреса.'

    def add_arguments(self, parser):
        parser.add_argument('subject_key')
        parser.add_argument('slug')
        choice = parser.add_mutually_exclusive_group()
        choice.add_argument('--show', type=int)
        choice.add_argument('--restore', type=int)
        parser.add_argument('--reviewer', default='')
        parser.add_argument('--reason', default='')

    @transaction.atomic
    def handle(self, subject_key, slug, show, restore, reviewer, reason, **options):
        topic = StudyTopic.objects.filter(subject_key=subject_key, slug=slug, demo=False).first()
        if topic is None:
            raise CommandError('Разбор не найден.')
        if show is None and restore is None:
            rows = topic.revisions.values('id', 'reviewer_label', 'reason', 'created_at')
            self.stdout.write(json.dumps(list(rows), ensure_ascii=False, default=str, indent=2))
            return
        revision = topic.revisions.filter(pk=show if show is not None else restore).first()
        if revision is None:
            raise CommandError('Версия не найдена у этого разбора.')
        if show is not None:
            self.stdout.write(json.dumps(revision.snapshot, ensure_ascii=False, indent=2))
            return
        material = TutorMaterial.objects.select_for_update().get(pk=topic.material_id)
        topic.refresh_from_db()
        try:
            identity = editor_identity(reviewer, reason)
            material.title = revision.snapshot['title']
            material.body = revision.snapshot['body']
            if revision.snapshot['subject'] != material.subject:
                raise ValidationError('Восстановление не может изменить предмет стабильного адреса.')
            topic.material = material
            topic.quiz = revision.snapshot['quiz']
            topic.author_credit = revision.snapshot['author']
            topic.reviewed_by = identity[1]
            topic.published = True
            topic.withdrawn_at = None
            validate_public_snapshot(capture(topic))
            topic.full_clean()
        except ValidationError as error:
            raise CommandError('; '.join(error.messages)) from error
        material.save(update_fields=['title', 'body'])
        topic.save(update_fields=['quiz', 'author_credit', 'reviewed_by', 'published', 'withdrawn_at'])
        record(topic, (identity[0], identity[1], f'Восстановление #{revision.pk}: {identity[2]}'[:300]))
        self.stdout.write(f'/learn/{subject_key}/{slug}/')
