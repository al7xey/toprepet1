"""Понятные правила помощника: разбор слов ученика и подбор из реальных опубликованных анкет.
Они работают всегда, а языковая модель (llm.py) только формулирует ответ поверх их результата."""
import re

SUBJECTS = {
    'Математика': ('матем', 'алгебр', 'геометр', 'профиль'),
    'Русский язык': ('русск', 'сочинен', 'диктант', 'орфограф', 'изложен'),
    'Английский язык': ('англий', 'english', 'engl', 'разговорн'),
    'Информатика': ('информат', 'python', 'пайтон', 'программир', 'алгоритм'),
    'Физика': ('физик',),
    'Химия': ('хими',),
    'Биология': ('биолог',),
    'История': ('истори',),
    'Обществознание': ('обществ',),
    'Начальные классы': ('начальн', 'первоклас', 'второклас', 'третьеклас', 'четвероклас'),
}
SCHEDULE = {
    'Будни утром': ('утр',),
    'Будни днём': ('днём', 'днем', 'после обеда'),
    'Будни вечером': ('вечер', 'после школ', 'после работ'),
    'Выходные': ('выходн', 'суббот', 'воскрес'),
}
GOALS = (
    ('Подготовка к ЕГЭ', ('егэ',)),
    ('Подготовка к ОГЭ', ('огэ', 'гиа')),
    ('Олимпиады', ('олимпиад',)),
    ('Домашние задания', ('домашк', 'домашн', 'д/з')),
    ('Разговорная практика', ('разговор', 'говорить', 'языковой барьер')),
    ('Подтянуть оценки', ('оценк', 'двойк', 'тройк', 'контрольн', 'подтянуть', 'отстаё', 'отстае')),
    ('Освоить с нуля', ('с нуля', 'начать учить', 'начинаю')),
)
ORDER = ('subject', 'goal', 'difficulty', 'schedule')  # какие уточнения собираем и в каком порядке
QUESTIONS = {
    'subject': 'По какому предмету нужны занятия?',
    'goal': 'Какая цель: подготовка к экзамену, подтянуть оценки, домашние задания или что-то ещё?',
    'difficulty': 'Что вызывает самые большие затруднения? Опишите своими словами, например тему или тип заданий.',
    'schedule': 'Когда удобно заниматься: будни утром, днём, вечером или выходные?',
}


def extract(text: str, awaiting: str | None = None) -> dict:
    """Достаёт из свободного текста предмет, цель, класс, бюджет и удобное время."""
    low = text.lower()
    found = {}
    subjects = [name for name, keys in SUBJECTS.items() if any(k in low for k in keys)]
    if subjects:
        found['subjects'] = subjects[:3]
    for goal, keys in GOALS:
        if any(k in low for k in keys):
            found['goal'] = goal
            break
    grade = re.search(r'(\d{1,2})\s*[- ]?\s*(?:класс|кл\b)', low)
    if grade and 1 <= int(grade.group(1)) <= 11:
        found['level'] = f'{int(grade.group(1))} класс'
    elif 'взросл' in low or 'для себя' in low:
        found['level'] = 'Взрослый'
    budget = re.search(r'(?:до|не больше|максимум|бюджет)\s*(\d[\d\s]{2,6})\s*(?:₽|руб|р\b|тыс)?', low) or re.search(r'(\d[\d\s]{2,6})\s*(?:₽|руб)', low)
    if budget:
        value = int(re.sub(r'\s', '', budget.group(1)))
        if 200 <= value <= 20000:
            found['budgetMax'] = value
    schedule = [name for name, keys in SCHEDULE.items() if any(k in low for k in keys)]
    if schedule:
        found['schedule'] = schedule
    if awaiting == 'difficulty' and text.strip():
        found['difficulty'] = text.strip()[:400]
    return found


def merge(state: dict, found: dict) -> dict:
    new = dict(state)
    for key, value in found.items():
        if key == 'subjects':
            new['subjects'] = [*dict.fromkeys([*new.get('subjects', []), *value])][:3]
        elif value:
            new[key] = value
    return new


def next_question(state: dict) -> str | None:
    """Какое уточнение ещё не собрано."""
    have = {'subject': bool(state.get('subjects')), 'goal': bool(state.get('goal')), 'difficulty': bool(state.get('difficulty')), 'schedule': bool(state.get('schedule'))}
    for key in ORDER:
        if not have[key] and (key == 'subject' or key not in state.get('asked', [])):
            return key
    return None


def _levels(tutor) -> str:
    return ' '.join([tutor.headline, *tutor.help_topics, *tutor.levels]).lower()


def score(tutor, state: dict) -> tuple[int, list[str]]:
    """Баллы и объяснение выбора. Нет подходящего предмета — анкета не предлагается."""
    reasons = []
    points = 0
    wanted = state.get('subjects', [])
    have = set(tutor.subjects)
    hit = [s for s in wanted if s in have]
    if wanted and not hit:
        return 0, []
    if hit:
        points += 10
        reasons.append(f'Предмет «{hit[0]}» указан в анкете')
    text = _levels(tutor)
    goal = state.get('goal', '')
    for exam in ('ЕГЭ', 'ОГЭ'):
        if exam in goal and exam.lower() in text:
            points += 4
            reasons.append(f'Готовит к {exam}, это есть в анкете')
    if 'олимпиад' in goal.lower() and 'олимпиад' in text:
        points += 4
        reasons.append('Готовит к олимпиадам')
    if 'разговор' in goal.lower() and 'разговор' in text:
        points += 4
        reasons.append('Ведёт разговорную практику')
    level = state.get('level', '')
    m = re.match(r'(\d+) класс', level)
    if m:
        grade = int(m.group(1))
        for lo, hi in re.findall(r'(\d{1,2})\s*[–-]\s*(\d{1,2})\s*класс', text):
            if int(lo) <= grade <= int(hi):
                points += 3
                reasons.append(f'Работает с учениками {lo}–{hi} классов')
                break

    budget = state.get('budgetMax')
    if budget:
        if tutor.student_price <= budget:
            points += 3
            reasons.append(f'Цена {tutor.student_price} ₽ за 60 минут укладывается в бюджет до {budget} ₽')
        else:
            points -= 2
    if tutor.rating is not None and float(tutor.rating) >= 4.5 and tutor.reviews_count:
        points += 2
        reasons.append(f'Оценка {float(tutor.rating):.1f} по отзывам учеников')
    if tutor.experience and len(reasons) < 3:
        reasons.append(f'Опыт: {tutor.experience}')
    return points, reasons[:3]


def match(state: dict, tutors, limit: int = 3) -> list[dict]:
    ranked = []
    for tutor in tutors:
        points, reasons = score(tutor, state)
        if points > 0:
            ranked.append((points, -tutor.sort_order, tutor, reasons))
    ranked.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [{'tutorId': t.id, 'reasons': reasons} for _, _, t, reasons in ranked[:limit]]


def draft_request(state: dict) -> dict | None:
    if not state.get('subjects'):
        return None
    parts = [state.get('goal') or 'Нужна помощь с предметом']
    if state.get('difficulty'):
        parts.append(f"Затруднения: {state['difficulty']}")
    return {
        'subjects': state['subjects'], 'customSubject': '', 'goal': state.get('goal') or 'Занятия по предмету', 'level': state.get('level', ''),
        'budgetMax': state.get('budgetMax'), 'schedule': state.get('schedule', []), 'description': '. '.join(parts)[:900],
    }


def rule_reply(state: dict, matches: list[dict], names: dict, question: str | None) -> str:
    """Ответ без языковой модели: понятный шаблон на основе собранных данных."""
    if question:
        known = []
        if state.get('subjects'):
            known.append(', '.join(state['subjects']).lower())
        if state.get('goal'):
            known.append(state['goal'][0].lower() + state['goal'][1:])
        lead = f"Записал: {', '.join(known)}. " if known else ''
        return lead + QUESTIONS[question]
    if not matches:
        return 'По этим условиям я не нашёл подходящей анкеты. Можно оформить заявку, и репетиторы откликнутся сами, либо изменить условия: предмет или бюджет.'
    who = ', '.join(names[m['tutorId']] for m in matches)
    return f'Подобрал по вашим ответам: {who}. Под каждой анкетой написано, почему она подходит. Откройте анкету или запишитесь, а если хотите получить отклики от других репетиторов, создайте заявку.'
