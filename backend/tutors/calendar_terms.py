"""Only advertised lessons are offered publicly; an existing booking retains its terms."""
from core.errors import ApiError
from lessons.models import Lesson
from lessons.services import visible_lessons


def offers_duration(request, tutor, duration):
    params = request.query_params
    if params.get('lessonId'):
        return visible_lessons(request.user).filter(pk=params['lessonId'], tutor=tutor,
                    duration_min=duration, status__in=Lesson.ACTIVE).exists()
    kind = params.get('kind', 'regular')
    if kind == 'intro':
        return duration == tutor.intro_minutes
    if kind != 'regular':
        raise ApiError('Выберите урок или знакомство')
    return duration in (tutor.durations or [60])
