import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from learning.models import StudyTopic, TutorMaterial
from tutors.models import Tutor


class Command(BaseCommand):
    help = 'Добавляет учебные примеры только на демостенд после seed_demo.'

    @transaction.atomic
    def handle(self, **options):
        if not settings.DEBUG:
            raise CommandError('Демо-примеры разрешены только при DEBUG=1.')
        backend = Path(__file__).resolve().parents[3]
        tutors = json.loads((backend / 'tutors/fixtures/demo_tutors.json').read_text(encoding='utf-8'))
        examples = json.loads((backend / 'learning/fixtures/study_examples.json').read_text(encoding='utf-8'))
        ids = {s: t['id'] for t in tutors for s in t['subjects']}
        created = 0
        for row in examples:
            if StudyTopic.objects.filter(subject_key=row['subjectKey'], slug=row['slug']).exists():
                continue
            tutor = Tutor.objects.filter(pk=ids[row['subject']]).first()
            if not tutor:
                raise CommandError('Сначала запустите seed_demo.')
            material = TutorMaterial.objects.create(tutor=tutor, subject=row['subject'], title=row['title'],
                                                     body='Демо, без авторской проверки. ' + row['body'])
            topic = StudyTopic(material=material, subject_key=row['subjectKey'], slug=row['slug'],
                               quiz=row['quiz'], author_credit='Демо', reviewed_by='Не проверено',
                               published=True, demo=True)
            topic.full_clean()
            topic.save()
            created += 1
        self.stdout.write(f'Новых демонстрационных тем: {created}.')
