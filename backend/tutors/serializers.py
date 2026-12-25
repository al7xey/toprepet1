import re

from django.conf import settings
from rest_framework import serializers

from core.utils import iso


_TIME = re.compile(r'^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$')


def tutor_json(t) -> dict:
    return {
        'id': t.id, 'name': t.name, 'photo': t.photo, **({'photoSrcSet': t.photo_srcset} if t.photo_srcset else {}), 'headline': t.headline,
        **({'lessonFormat': t.lesson_format} if t.lesson_format else {}),
        'subjects': t.subjects, 'cardSubjects': t.card_subjects or ' / '.join(t.subjects), 'helpTopics': t.help_topics or t.subjects,
        'experience': t.experience, 'intro': t.intro, 'approach': t.approach, 'achievements': t.achievements,
        'price': t.price, 'studentPrice': t.student_price, 'introMinutes': t.intro_minutes,
        'rating': float(t.rating) if t.rating is not None else None, 'reviewsCount': t.reviews_count, 'status': t.status, 'timezone': t.timezone,
        'documentsVerified': t.documents_verified if hasattr(t, 'documents_verified') else t.documents.filter(status='approved').exists(),
        'durations': t.durations or [60], 'moderationPending': t.moderation_pending,
    }


def profile_json(t) -> dict:
    from .versions import editing
    t = editing(t)
    version = t.versions.first()
    editing_version_state = (
        version.state if settings.PRO_SANDBOX and t.status == 'published' and version
        and version.state in ('pending', 'rejected') else None
    )
    moderation_pending = t.moderation_pending
    if settings.PRO_SANDBOX and t.status == 'published' and version:
        moderation_pending = version.state == 'pending' or (version.state == 'superseded' and t.moderation_reviewed_at is None)
    return {
        'name': t.name, 'headline': t.headline, 'about': t.intro, 'approach': t.approach, 'subjects': t.subjects, 'levels': t.levels,
        **({'publicationPolicy': 'moderated', 'lessonFormat': t.lesson_format} if settings.PRO_SANDBOX else {}),
        'studyTopicKeys': t.study_topic_keys, 'ownerPaused': t.owner_paused,
        'experience': t.experience, 'education': t.achievements, 'price': t.price, 'introMinutes': t.intro_minutes,
        'durations': t.durations or [60], 'photo': t.photo or None, 'status': t.status, 'slug': t.id, 'moderationNote': t.moderation_note or None,
        'moderationPending': moderation_pending,
        'versionNote': version.note if version else None,
        'editingVersionState': editing_version_state,
    }


def slot_json(slot: dict) -> dict:
    return {'start': iso(slot['start']), 'available': slot['available']}


def exception_json(e) -> dict:
    return {'date': e.date.isoformat(), 'kind': e.kind, 'intervals': e.intervals}


def document_json(d, request=None) -> dict:
    return {'id': d.id, 'title': d.title, 'revision': d.revision, 'status': d.status, 'downloadUrl': request.build_absolute_uri(f'/documents/{d.pk}/file') if request and d.file else None,
            'rejectionReason': d.rejection_reason or None, 'rejectionComment': d.rejection_comment or None}


class IntervalIn(serializers.Serializer):
    """Интервал «с 18:00 до 21:00»: поле `from` — ключевое слово Python, поэтому разбираем вручную."""

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError('Неверный интервал')
        start, end = str(data.get('from', '')), str(data.get('to', ''))
        if not _TIME.match(start) or not _TIME.match(end):
            raise serializers.ValidationError('Время в формате 18:00')
        if start >= end:
            raise serializers.ValidationError('Начало должно быть раньше конца')
        return {'from': start, 'to': end}


class DayIn(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=1, max_value=7)
    intervals = IntervalIn(many=True, max_length=24)


class WeekIn(serializers.Serializer):
    days = DayIn(many=True, max_length=7)

    def validate_days(self, days):
        if len({day["weekday"] for day in days}) != len(days):
            raise serializers.ValidationError("Дни недели не должны повторяться")
        return days


class ExceptionIn(serializers.Serializer):
    date = serializers.DateField()
    kind = serializers.ChoiceField(choices=['off', 'extra', 'replace'])
    intervals = IntervalIn(many=True, max_length=24, required=False)

    def validate(self, data):
        if data['kind'] in ('extra', 'replace') and not data.get('intervals'):
            raise serializers.ValidationError('Добавьте интервал или выберите выходной')
        return data


class AchievementIn(serializers.Serializer):
    title = serializers.CharField(max_length=200, allow_blank=True)
    text = serializers.CharField(max_length=1000, allow_blank=True)


class ProfilePatchIn(serializers.Serializer):
    lessonFormat = serializers.ChoiceField(choices=['online','in_person','both'], required=False)
    name = serializers.CharField(max_length=120, required=False)
    headline = serializers.CharField(max_length=200, allow_blank=True, required=False)
    about = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    approach = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    subjects = serializers.ListField(child=serializers.CharField(max_length=80), max_length=12, required=False)
    studyTopicKeys = serializers.ListField(
        child=serializers.RegexField(r"\A[-a-zA-Z0-9_]{1,50}/[-a-zA-Z0-9_]{1,50}\Z", trim_whitespace=False),
        max_length=20, required=False,
    )
    levels = serializers.ListField(child=serializers.CharField(max_length=80), max_length=12, required=False)
    experience = serializers.CharField(max_length=200, allow_blank=True, required=False)
    education = AchievementIn(many=True, required=False)
    price = serializers.IntegerField(min_value=0, max_value=100000, required=False)
    introMinutes = serializers.IntegerField(min_value=0, max_value=60, required=False)
    durations = serializers.ListField(child=serializers.IntegerField(min_value=15, max_value=240), max_length=6, required=False)
    photo = serializers.CharField(max_length=500, allow_null=True, allow_blank=True, required=False)
    slug = serializers.CharField(required=False)
    status = serializers.CharField(required=False)


class TutorQueryIn(serializers.Serializer):
    query = serializers.CharField(max_length=200, allow_blank=True, required=False, default='')
    subject = serializers.CharField(max_length=120, allow_blank=True, required=False)
    subjects = serializers.ListField(child=serializers.CharField(max_length=120), max_length=20, required=False)
    priceMin = serializers.IntegerField(min_value=0, max_value=1000000, required=False)
    priceMax = serializers.IntegerField(min_value=0, max_value=1000000, required=False)
    limit = serializers.IntegerField(min_value=1, max_value=50, required=False, default=8)
    cursor = serializers.IntegerField(min_value=0, max_value=10000000, required=False, default=0)
    readyNow = serializers.BooleanField(required=False, default=False)
    hasIntro = serializers.BooleanField(required=False, default=False)
    sort = serializers.ChoiceField(choices=['recommended', 'price_asc', 'price_desc'], default='recommended')

    def validate(self, data):
        if data.get('priceMin', 0) > data.get('priceMax', 1000000):
            raise serializers.ValidationError('Минимальная цена больше максимальной')
        return data
