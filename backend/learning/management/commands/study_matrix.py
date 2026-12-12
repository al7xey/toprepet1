import json
from collections import Counter
from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_slug

from learning.quiz import validate_quiz
from learning.topics import published_topics
from services.contacts import has_contacts
from tutors.placement import visible_tutors


def demo_tutor_ids():
    fixture = Path(__file__).resolve().parents[3] / 'tutors' / 'fixtures' / 'demo_tutors.json'
    return {row['id'] for row in json.loads(fixture.read_text(encoding='utf-8'))}


def is_reviewable(topic):
    material = topic.material
    fields = (material.subject, material.title, material.body, topic.author_credit, topic.reviewed_by)
    if not all(s.strip() for s in fields) or any(has_contacts(s) for s in fields[:-1]):
        return False
    try:
        validate_slug(topic.subject_key)
        validate_slug(topic.slug)
        validate_quiz(topic.quiz)
    except ValidationError:
        return False
    # An article may remain public after its author leaves a subject or is hidden.
    return True


class Command(BaseCommand):
    help = 'Сверить опубликованные темы с актуальным каталогом. Демо-анкеты не засчитываются.'

    def add_arguments(self, parser):
        parser.add_argument('--check', action='store_true')

    def handle(self, check, **options):
        demo = demo_tutor_ids()
        catalog = visible_tutors().exclude(pk__in=demo)
        subjects = Counter(s.strip() for items in catalog.values_list('subjects', flat=True)
                           for s in set(items) if s.strip())
        topics = published_topics().filter(demo=False).exclude(material__tutor_id__in=demo)
        rows = {subject: [] for subject in subjects}
        invalid = 0
        for t in topics:
            if not is_reviewable(t):
                invalid += 1
                continue
            if t.material.subject in rows:
                rows[t.material.subject].append({
                    'title': t.material.title, 'author': t.author_credit,
                    'reviewer': t.reviewed_by, 'questions': len(t.quiz),
                    'url': f'/learn/{t.subject_key}/{t.slug}/',
                })
        matrix = [{'subject': s, 'tutors': subjects[s], 'topics': rows[s],
                   'missing': max(0, 2 - len(rows[s]))} for s in sorted(subjects)]
        self.stdout.write(json.dumps(matrix, ensure_ascii=False, indent=2))
        if check and invalid:
            raise CommandError(f'Некорректных опубликованных разборов: {invalid}.')
        if check and (not matrix or any(row['missing'] for row in matrix)):
            raise CommandError('Недостаточно проверенных тем или нет активных недемонстрационных анкет.')
