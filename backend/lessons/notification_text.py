"""Публичное описание выбранного урока для личного уведомления ученика."""
from zoneinfo import ZoneInfo


def lesson_when(start):
    return start.astimezone(ZoneInfo('Europe/Moscow')).strftime('%d.%m.%Y в %H:%M МСК')


def confirmed_notice(lesson):
    return f'{lesson.subject} · {lesson.tutor.name} · {lesson_when(lesson.start)}'
