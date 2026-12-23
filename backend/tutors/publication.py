from core.errors import ApiError


def validate_listing(tutor):
    from .contact_preview import require_contacts
    require_contacts(tutor)
    if not (tutor.name.strip() and tutor.photo and any(str(s).strip() for s in tutor.subjects)
            and tutor.price > 0 and tutor.lesson_format in ('online', 'in_person', 'both')
            and tutor.durations and all(type(n) is int and 15 <= n <= 240 for n in tutor.durations)):
        raise ApiError('Укажите имя, фото, предметы, цену, длительность и формат занятий')
