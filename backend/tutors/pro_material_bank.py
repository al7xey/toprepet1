"""Small, hand-authored subject bank for the local template builder, not a model."""
from dataclasses import dataclass
import re


@dataclass(frozen=True)
class Example:
    question: str
    answer: str


@dataclass(frozen=True)
class Topic:
    rule: str
    examples: tuple[Example, ...]
    error: str
    correction: str


QUADRATIC = Topic(
    rule='Для ax² + bx + c = 0 (a ≠ 0) вычислите D = b² − 4ac. Если D > 0, два корня; если D = 0, один; если D < 0, действительных корней нет.',
    examples=(
        Example('Решите x² − 5x + 6 = 0.', 'x = 2 или 3; (x − 2)(x − 3) = 0.'),
        Example('Решите x² − 6x + 9 = 0.', 'x = 3; D = 36 − 36 = 0.'),
        Example('Решите x² + 4x + 5 = 0 в действительных числах.', 'Нет действительных корней; D = 16 − 20 = −4.'),
        Example('Решите 2x² − 7x + 3 = 0.', 'x = 1/2 или 3; D = 49 − 24 = 25.'),
        Example('При каком c уравнение x² − 8x + c = 0 имеет один действительный корень?', 'c = 16; D = 64 − 4c = 0.'),
    ),
    error='Ученик записал D = 16 + 20 = 36 для x² + 4x + 5 = 0 и получил два корня. Найдите ошибку.',
    correction='В формуле D = b² − 4ac перед произведением стоит минус. D = 16 − 20 = −4, поэтому действительных корней нет.',
)

PERCENT = Topic(
    rule='p% числа A равно A × p/100. После повышения на p% новое значение равно A × (1 + p/100), после снижения — A × (1 − p/100). Сравнивайте с исходной базой.',
    examples=(
        Example('Найдите 15% от 240.', '36: 240 × 0,15 = 36.'),
        Example('Цена 800 ₽ снижена на 25%. Найдите новую цену.', '600 ₽: 800 × 0,75 = 600.'),
        Example('После повышения на 20% цена стала 720 ₽. Какой она была?', '600 ₽: 720 ÷ 1,2 = 600.'),
        Example('Число выросло с 80 до 100. На сколько процентов?', '25%: (100 − 80) ÷ 80 × 100% = 25%.'),
        Example('Товар стоил 1000 ₽, затем подорожал на 10% и подешевел на 10%. Найдите итоговую цену.', '990 ₽: 1000 × 1,1 × 0,9 = 990.'),
    ),
    error='После повышения с 1000 ₽ на 10% и такого же снижения ученик получил 1000 ₽. Найдите ошибку.',
    correction='Снижение считается от новой цены 1100 ₽: 10% от 1100 — 110 ₽. Итог 990 ₽, а не 1000 ₽.',
)

PAST = Topic(
    rule='Past Simple описывает завершённое действие в прошлом. В утверждении используйте форму V2 (например, went); в отрицании — did not + V1; в вопросе — Did + подлежащее + V1. У be особые формы was/were.',
    examples=(
        Example('Вставьте форму глагола: She (visit) her grandma yesterday.', 'She visited her grandma yesterday.'),
        Example('Вставьте форму глагола: We (go) to the park last Sunday.', 'We went to the park last Sunday.'),
        Example('Сделайте отрицание: He watched TV yesterday.', 'He did not watch TV yesterday.'),
        Example('Составьте общий вопрос: They played football last week.', 'Did they play football last week?'),
        Example('Вставьте was или were: I ___ at home, and my friends ___ at school.', 'I was at home, and my friends were at school.'),
    ),
    error='Исправьте: Did she went to school yesterday?',
    correction='Did she go to school yesterday? Прошедшее время уже выражено вспомогательным did, поэтому основной глагол — go, не went.',
)

# Deliberately narrow matching; do not pretend arbitrary user goals or subtopics were interpreted.
TOPICS = {
    'квадратные уравнения': QUADRATIC, 'квадратное уравнение': QUADRATIC,
    'проценты': PERCENT, 'задачи на проценты': PERCENT,
    'past simple': PAST, 'past simple tense': PAST, 'past simple (простое прошедшее время)': PAST,
}


def subject_template(kind, topic):
    normalized = re.sub(r'\s+', ' ', topic.lower().strip()).rstrip('.!')
    bank = TOPICS.get(normalized)
    if bank is None:
        return None
    samples = bank.examples

    def numbered(items, field):
        return '\n'.join(f'{i}. {getattr(item, field)}' for i, item in enumerate(items, 1))

    def sheet(items, test=False):
        questions = numbered(items, 'question')
        if test:
            questions += '\nПо 2 балла за каждый верный ответ с необходимым обоснованием. Всего 10 баллов.'
        return 'Задания\n' + questions + '\n\nКлюч для преподавателя\n' + numbered(items, 'answer')

    formats = {
        'plan': '\n\n'.join([
            '5 мин — актуализация. ' + samples[0].question,
            '10 мин — правило. ' + bank.rule,
            '20 мин — самостоятельная работа.\n' + numbered(samples[1:4], 'question'),
            '5 мин — разбор типичной ошибки. ' + bank.error + '\n' + bank.correction,
            '5 мин — закрепление. ' + samples[4].question,
            'Ключ к пяти примерам\n' + numbered(samples, 'answer'),
            'Итого 45 минут. Настройте темп и сложность под уровень ученика.',
        ]),
        'tasks': sheet(samples[:3]) + '\n\nДополнительное задание\n' + samples[3].question + '\nОтвет: ' + samples[3].answer,
        'test': sheet(samples, test=True),
        'homework': sheet(samples[2:]) + '\n\nЧерез день повторите третье задание без подсказки.',
        'explain': 'Правило\n' + bank.rule + '\n\nПример\n' + samples[0].question + '\n' + samples[0].answer
            + '\n\nПроверка понимания\n' + samples[1].question + '\nОтвет: ' + samples[1].answer,
        'errors': 'Типичная ошибка\n' + bank.error + '\n\nИсправление\n' + bank.correction
            + '\n\nПроверка понимания\n' + samples[3].question + '\nОтвет: ' + samples[3].answer,
    }
    return formats[kind] + '\n\nГотовый локальный банк. Проверьте соответствие уровня и цели перед выдачей.'
