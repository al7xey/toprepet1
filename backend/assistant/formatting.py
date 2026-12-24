"""Render school notation as plain text without reinterpreting code or Excel formulas."""
import re

GREEK = dict(zip('alpha beta gamma delta varepsilon epsilon theta lambda mu pi rho sigma tau varphi phi omega Delta Omega'.split(), 'αβγδεεθλμπρστφφωΔΩ', strict=True))
PROTECTED = re.compile(
    r'^ {0,3}(?P<fence>`{3,}|~{3,})[^\n]*\n(?P<block>[\s\S]*?)(?:^ {0,3}(?P=fence)[ \t]*(?:\n|\Z)|\Z)'
    r'|(?P<tick>`+)(?P<inline>[^\n]+?)(?P=tick)(?!`)'
    r'|(?P<raw>^[ \t]*(?:=|\t| {4})[^\n]+)',
    re.M,
)
MATH_DELIMITERS = re.compile(r'\$\$([\s\S]+?)\$\$|(?<!\$)\$([^$\n]+?)\$(?![\w$])')


def _fraction(match: re.Match) -> str:
    return '/'.join(part if re.fullmatch(r'\d+(?:[.,]\d+)?|[^\W\d_]', part.strip()) else f'({part})' for part in match.groups())


def _exponent(match: re.Match) -> str:
    power = match[1]
    return '^' + (power if re.fullmatch(r'[\w]+|\\circ', power) else f'({power})')


def _prose(text: str) -> str:
    # Unmatched characters can be code operators, anchor symbols or currency.
    text = MATH_DELIMITERS.sub(lambda m: next(part for part in m.groups() if part is not None).strip(), text)
    for _ in range(3):
        text = re.sub(r'\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}', _fraction, text)
        text = re.sub(r'\\sqrt\{([^{}]*)\}', r'√(\1)', text)
        text = re.sub(r'\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}', r'\1', text)
    text = re.sub(r'\^\{([^{}]*)\}', _exponent, text)
    text = re.sub(r'_\{([^{}]*)\}', r'_\1', text)
    for tex, char in (('\\pm', '±'), ('\\cdot', '·'), ('\\times', '×'), ('\\leq', '≤'), ('\\le ', '≤ '), ('\\geq', '≥'), ('\\ge ', '≥ '), ('\\neq', '≠'), ('\\approx', '≈'),
                      ('\\infty', '∞'), ('\\Rightarrow', '⇒'), ('\\rightarrow', '→'), ('\\left', ''), ('\\right', ''), ('\\quad', ' '), ('\\,', ' '), ('\\;', ' '), ('\\ ', ' '),
                      ('\\(', ''), ('\\)', ''), ('\\[', ''), ('\\]', '')):
        text = text.replace(tex, char)
    text = re.sub(r'\^\s*\\circ', '°', text).replace('\\circ', '°').replace('\\angle', '∠').replace('\\triangle', '△')
    text = re.sub(r'\\(' + '|'.join(GREEK) + r')\b', lambda m: GREEK[m[1]], text)
    text = re.sub(r'[ \t]*\\(arcsin|arccos|arctg|arctan|sin|cos|tg|tan|ctg|cot|log|ln|lg|lim|max|min)\b[ \t]*(?:\{([^{}]*)\})?',
                  lambda m: f' {m[1]} ' + (m[2] or ''), text)
    text = re.sub(r'(\d/\d+)(?=[^\W\d_])', r'\1 ', text)
    text = re.sub(r'[ \t]*([·×])[ \t]*', r' \1 ', text)
    text = re.sub(r'^#{1,6}[ \t]+', '', text, flags=re.M)
    text = re.sub(r'^[ \t]*---+[ \t]*$', '', text, flags=re.M)
    text = re.sub(r'(?<![\w*])\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*(?![\w*])', r'\1', text)
    text = re.sub(r'(?<=\S)[ \t]{2,}', ' ', text)
    return re.sub(r'[ \t]+\n', '\n', text)


def plain(text: str) -> str:
    parts = []
    start = 0
    for protected in PROTECTED.finditer(text):
        parts.append(_prose(text[start:protected.start()]))
        content = protected['block'] if protected['fence'] else protected['inline'] if protected['tick'] else protected['raw']
        parts.append(content)
        start = protected.end()
    parts.append(_prose(text[start:]))
    # Only trim blank lines globally; indentation can be actual Python source.
    return ''.join(parts).strip('\n').rstrip(' \t')
