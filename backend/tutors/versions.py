import copy
import hashlib
import json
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


def decision_revision(tutor, version=None):
    """Private opaque revision of the exact moderator decision target.

    Call under the same Tutor row lock as the decision when validating writes.
    Unlike the legacy millisecond timestamp this also changes when the version
    is decided, even if its submitted time remains unchanged.
    """
    version = version if version is not None else tutor.versions.first()
    snapshot = version.data if settings.PRO_SANDBOX and tutor.status == 'published' and version and version.state in ('pending', 'rejected') else capture(tutor)
    snapshot_revision = hashlib.sha256(json.dumps(snapshot, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    payload = '|'.join((
        tutor.status,
        tutor.submitted_at.isoformat() if tutor.submitted_at else '',
        tutor.moderation_reviewed_at.isoformat() if tutor.moderation_reviewed_at else '',
        str(version.pk) if version else '',
        version.state if version else '',
        snapshot_revision,
    ))
    return hashlib.sha256(payload.encode()).hexdigest()
