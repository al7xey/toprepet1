import json
from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from services.contacts import has_contacts

from learning.models import StudyTopic, TutorMaterial


class Command(BaseCommand):
    help = 'Опубликовать проверенный материал с согласия автора; при обновлении сохранить URL.'

    def add_arguments(self, parser):
        parser.add_argument('material_id')
        parser.add_argument('subject_key')
        parser.add_argument('slug')
        parser.add_argument('quiz_file', type=Path)
        parser.add_argument('--reviewer', required=True)

    @transaction.atomic
    def handle(self, material_id, subject_key, slug, quiz_file, reviewer, **options):
        try:
            quiz = json.loads(quiz_file.read_text(encoding='utf-8'))
        except (OSError, ValueError) as exc:
            raise CommandError('Не удалось открыть JSON теста.') from exc
        material = TutorMaterial.objects.select_for_update().filter(pk=material_id).first()
        if material is None:
            raise CommandError('Материал не найден.')
        author = material.tutor.name
        if any(has_contacts(v) for v in (author, material.subject, material.title, material.body)):
            raise CommandError('Уберите контакты из публичных полей.')
        topic = StudyTopic.objects.filter(material=material).first()
        if topic is None:
            topic = StudyTopic(material=material, subject_key=subject_key, slug=slug)
        elif (topic.subject_key, topic.slug) != (subject_key, slug):
            raise CommandError('Адрес существующего разбора менять нельзя.')
        if topic.demo:
            raise CommandError('Демо-пример нельзя публиковать как авторскую работу.')
        topic.author_credit = author
        topic.quiz = quiz
        topic.reviewed_by = reviewer
        topic.published = True
        try:
            topic.full_clean()
        except ValidationError as exc:
            raise CommandError('; '.join(exc.messages)) from exc
        topic.save()
        self.stdout.write(f'/learn/{subject_key}/{slug}/')
