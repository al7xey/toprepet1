import copy
from django.conf import settings

FIELDS = ('name', 'headline', 'intro', 'approach', 'subjects', 'levels', 'study_topic_keys',
          'experience', 'achievements', 'price', 'intro_minutes', 'durations', 'photo',
          'photo_srcset', 'help_topics', 'card_subjects', 'lesson_format')


def capture(tutor):
    return {key: copy.deepcopy(getattr(tutor, key)) for key in FIELDS}


def apply(tutor, data):
    for key in FIELDS:
        if key in data:
            setattr(tutor, key, copy.deepcopy(data[key]))


def editing(tutor):
    if not settings.PRO_SANDBOX or tutor.status != 'published':
        return tutor
    version = tutor.versions.first()
    if version and version.state in ('pending', 'rejected'):
        tutor = copy.copy(tutor)
        apply(tutor, version.data)
    return tutor
