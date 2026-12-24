from xml.etree import ElementTree as ET

import pytest

from accounts.models import User
from learning.models import StudyTopic, TutorMaterial
from tutors.models import Tutor

pytestmark = pytest.mark.django_db

NS = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}


def locations(client, path):
    response = client.get(path)
    assert response.status_code == 200 and response['Cache-Control'] == 'no-store'
    assert response['Content-Type'].startswith('application/xml')
    # XML is generated locally by Django's sitemap view in this test.
    return {element.text for element in ET.fromstring(response.content).findall('.//s:loc', NS)}  # nosec B314


def test_published_profiles_and_topics_are_discovered_and_removed(client, settings):
    settings.DEBUG = True  # Demo material is still not indexable.
    tutor = Tutor.objects.create(id='t-sitemap', name='Преподаватель', status='published',
                                 user=User.objects.create(email='sitemap@example.test', name='Автор', role='tutor'))
    Tutor.objects.create(id='orphan', name='Нет адресата', status='published')
    real = TutorMaterial.objects.create(tutor=tutor, title='Закон Ома', subject='Физика', body='Разбор')
    demo = TutorMaterial.objects.create(tutor=tutor, title='Пробный', subject='Физика', body='Пример')
    topic = StudyTopic.objects.create(material=real, subject_key='phys', slug='ohm', published=True, quiz=[])
    StudyTopic.objects.create(material=demo, subject_key='phys', slug='demo', published=True, demo=True, quiz=[])

    assert locations(client, '/sitemap-live/profiles.xml') == {'https://toprepet.ru/teachers/t-sitemap/'}
    assert locations(client, '/sitemap-live/topics.xml') == {'https://toprepet.ru/learn/phys/ohm/'}
    tutor.status = 'hidden'
    tutor.save(update_fields=['status'])
    topic.published = False
    topic.save(update_fields=['published'])
    assert locations(client, '/sitemap-live/profiles.xml') == set()
    assert locations(client, '/sitemap-live/topics.xml') == set()
    assert client.get('/sitemap-live/unknown.xml').status_code == 404
