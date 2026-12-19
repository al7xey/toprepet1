from django.core.exceptions import ValidationError

from services.contacts import has_contacts

PRACTICE_QUESTION_COUNT = 10
MAX_QUESTIONS = 20


def validate_quiz(quiz):
    """The practice quiz is public, not a graded exam. Reject malformed keys at review."""
    if not isinstance(quiz, list) or not 1 <= len(quiz) <= MAX_QUESTIONS:
        raise ValidationError(f'В тесте должно быть от 1 до {MAX_QUESTIONS} вопросов.')
    for item in quiz:
        if not isinstance(item, dict) or set(item) != {'prompt', 'options', 'correct', 'explanation'}:
            raise ValidationError('Нужны вопрос, варианты, правильный ответ и пояснение.')
        options = item['options']
        if not isinstance(options, list) or not 2 <= len(options) <= 5:
            raise ValidationError('Нужно от 2 до 5 вариантов ответа.')
        if not all(isinstance(s, str) and s.strip() and len(s) <= 600 and not has_contacts(s)
                   for s in (item['prompt'], *options, item['explanation'])):
            raise ValidationError('Заполните тексты теста без ссылок и контактов.')
        if len(set(s.strip().casefold() for s in options)) != len(options):
            raise ValidationError('Варианты ответа не должны повторяться.')
        if type(item['correct']) is not int or not 0 <= item['correct'] < len(options):
            raise ValidationError('Укажите номер правильного ответа, начиная с нуля.')
