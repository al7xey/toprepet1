import json
from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from learning.editorial import capture, editor_identity, record, validate_public_snapshot
from learning.models import StudyTopic, TutorMaterial


class Command(BaseCommand):
    help = 'Опубликовать проверенный материал с согласия автора; при обновлении сохранить URL.'

    def add_arguments(self, parser):
        parser.add_argument('material_id')
        parser.add_argument('subject_key')
        parser.add_argument('slug')
        parser.add_argument('quiz_file', type=Path)
        parser.add_argument('--reviewer', required=True)
        parser.add_argument('--reason', default='')
        parser.add_argument('--title')
        parser.add_argument('--body-file', type=Path)

    @transaction.atomic
    def handle(self, material_id, subject_key, slug, quiz_file, reviewer, reason, title, body_file, **options):
        try:
            quiz = json.loads(Path(quiz_file).read_text(encoding='utf-8'))
            body = Path(body_file).read_text(encoding='utf-8').strip() if body_file else None
        except (OSError, ValueError) as exc:
            raise CommandError('Не удалось открыть JSON теста.') from exc
        material = TutorMaterial.objects.select_for_update().filter(pk=material_id).first()
        if material is None:
            raise CommandError('Материал не найден.')
        topic = StudyTopic.objects.filter(material=material).first()
        if topic is None:
            topic = StudyTopic(material=material, subject_key=subject_key, slug=slug)
        elif (topic.subject_key, topic.slug) != (subject_key, slug):
            raise CommandError('Адрес существующего разбора менять нельзя.')
        if topic.demo:
            raise CommandError('Демо-пример нельзя публиковать как авторскую работу.')
        try:
            identity = editor_identity(reviewer, reason)
            if title is not None:
                material.title = title.strip()
            if body is not None:
                material.body = body
            material.full_clean(exclude=['tutor'])
            if len(material.body) > 4000:
                raise ValidationError('Разбор должен содержать не более 4000 символов.')
            topic.material = material
            topic.author_credit = material.tutor.name
            topic.quiz = quiz
            topic.reviewed_by = identity[1]
            topic.published = True
            topic.withdrawn_at = None
            validate_public_snapshot(capture(topic))
            topic.full_clean()
        except ValidationError as exc:
            raise CommandError('; '.join(exc.messages)) from exc
        material.save(update_fields=['title', 'body'])
        topic.save()
        record(topic, identity)
        self.stdout.write(f'/learn/{subject_key}/{slug}/')
