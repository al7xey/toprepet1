"""Model subject hints are optional; only Django can create a catalog route."""
from urllib.parse import urlencode

from .formatting import plain
from .rules import SUBJECTS

# The catch-all does not identify a real subject and must not be suggested.
CATALOG_SUBJECTS = tuple(name for name, aliases in SUBJECTS.items() if aliases)
SUBJECT_INSTRUCTION = (
    'На первой строке напиши SUBJECT: и точное название одного предмета из списка: '
    + ', '.join(CATALOG_SUBJECTS)
    + '. Если предмет неизвестен или неоднозначен, напиши SUBJECT: UNKNOWN. '
      'Затем с новой строки напиши объяснение. В объяснении не предлагай репетиторов и не проси выбрать предмет для поиска.'
)


def catalog_subject(value) -> str | None:
    return value if isinstance(value, str) and value in CATALOG_SUBJECTS else None


def study_answer(raw: str) -> tuple[str, str | None]:
    first, separator, body = raw.lstrip('\r\n').partition('\n')
    if first.startswith('SUBJECT:'):
        # Discard metadata even if the value is invalid. No second provider call.
        return plain(body) if separator else '', catalog_subject(first.removeprefix('SUBJECT:').strip())
    # Legacy responses, prompts without classification and malformed output still show the explanation.
    return plain(raw), None


def catalog_url(subject) -> str | None:
    subject = catalog_subject(subject)
    return '/teachers/?' + urlencode({'subject': subject}) if subject else None
