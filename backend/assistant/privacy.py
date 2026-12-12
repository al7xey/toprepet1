"""Remove contact details at the boundary of external model calls, not from local history."""
import re

_EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')
_MESSENGER = re.compile(r'(?:https?://|\b(?:t\.me|wa\.me|telegram\.me|vk\.me|wa\.link)/)\S+|(?<!\w)@[\w]{3,}', re.I)
_PHONE = re.compile(
    r'(?<![\w+])(?:\+\d(?:[ \t().-]*\d){6,14}|(?:8|7)[ \t.-]*\(\d{3}\)[ \t.-]*\d{3}[ \t.-]*\d{2}[ \t.-]*\d{2}|'
    r'(?:8|7)[ \t.-]+\d{3}[ \t.-]+\d{3}[ \t.-]+\d{2}[ \t.-]+\d{2})(?!\d)'
)
_LABELED_PHONE = re.compile(r'(?P<label>\b(?:тел(?:ефон)?\.?|ватсап|whats?app|phone|звоните)[ \t]*[:=]?[ \t]*)'
                            r'(?:\+?\d(?:[ \t().-]*\d){6,14})(?!\d)', re.I)


def redact_contacts(text: str) -> str:
    """Recognize common contact formats without treating long mathematical integers as phones."""
    text = _EMAIL.sub('[почта скрыта]', text)
    text = _MESSENGER.sub('[контакт скрыт]', text)
    text = _LABELED_PHONE.sub(r'\g<label>[телефон скрыт]', text)
    return _PHONE.sub('[телефон скрыт]', text)
