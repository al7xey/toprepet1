import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from learning.models import StudyTopic, TutorMaterial
from tutors.models import Tutor


class Command(BaseCommand):
    help = 'Добавляет учебные примеры только на демостенд после seed_demo.'

    def add_arguments(self, parser):
        parser.add_argument('--refresh-examples', action='store_true',
                            help='Обновить содержимое ранее созданных примеров на тестовой БД.')

    @transaction.atomic
    def handle(self, **options):
        if not settings.DEBUG:
            raise CommandError('Демо-примеры разрешены только при DEBUG=1.')
        backend = Path(__file__).resolve().parents[3]
        tutors = json.loads((backend / 'tutors/fixtures/demo_tutors.json').read_text(encoding='utf-8'))
        examples = json.loads((backend / 'learning/fixtures/study_examples.json').read_text(encoding='utf-8'))
        ids = {s: t['id'] for t in tutors for s in t['subjects']}
        created = refreshed = 0
        for row in examples:
            address = {'subject_key': row['subjectKey'], 'slug': row['slug']}
            topic = StudyTopic.objects.select_related('material').filter(**address).first()
            tutor_id = ids[row['subject']]
            if topic:
                # A fixture may share its address with reviewed or withdrawn work. Never replace it.
                if (not options['refresh_examples'] or not topic.demo or not topic.published
                        or topic.withdrawn_at or topic.material.tutor_id != tutor_id or topic.revisions.exists()):
                    continue
                material = topic.material
                if (material.title, material.body, topic.quiz) == (row['title'], row['body'], row['quiz']):
                    continue
                material.title, material.body, topic.quiz = row['title'], row['body'], row['quiz']
                material.save(update_fields=['title', 'body'])
                topic.full_clean()
                topic.save(update_fields=['quiz'])
                refreshed += 1
                continue
            tutor = Tutor.objects.filter(pk=tutor_id).first()
            if not tutor:
                raise CommandError('Сначала запустите seed_demo.')
            material = TutorMaterial.objects.create(tutor=tutor, subject=row['subject'], title=row['title'], body=row['body'])
            topic = StudyTopic(material=material, **address, quiz=row['quiz'], author_credit='Демо',
                               reviewed_by='Не проверено', published=True, demo=True)
            topic.full_clean()
            topic.save()
            created += 1
        self.stdout.write(f'Новых демонстрационных тем: {created}. Обновлено: {refreshed}.')
