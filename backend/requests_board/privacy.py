"""Contact-free request previews (the accepted conversation is a separate surface)."""
from core.errors import ApiError
from services.contacts import CONTACTS_MESSAGE, has_contacts


def require_contact_free(*values):
    if any(has_contacts(text) for text in values):
        raise ApiError(CONTACTS_MESSAGE)


def preview_text(text):
    # Some pre-moderation records predate input validation. Preserve originals for the owner.
    return 'Контакт скрыт' if has_contacts(text) else text


def anonymous_preview(data):
    result = {k: v for k, v in data.items() if k not in ('studentPhoto', 'studentId')}
    result['studentId'] = ''  # Backward-compatible; not a cross-request identifier.
    first = result['studentName'].split(maxsplit=1)
    result['studentName'] = first[0] if first and not has_contacts(first[0]) else 'Ученик'
    for k in ('subject', 'customSubject', 'goal', 'level', 'description'):
        result[k] = preview_text(result[k])
    for k in ('subjects', 'schedule'):
        result[k] = [preview_text(v) for v in result[k]]
    return result
