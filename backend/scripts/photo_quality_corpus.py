"""Generate versioned synthetic schoolwork photos and a reference manifest (offline)."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

VERSION = 1
SIZE = (840, 500)

# Each row is a five-bit bitmap; these glyphs stay independent of host fonts.
PRINT = {
    'А': (14, 17, 17, 31, 17, 17, 17), 'В': (30, 17, 17, 30, 17, 17, 30),
    'Г': (31, 16, 16, 16, 16, 16, 16), 'Д': (14, 10, 10, 10, 17, 31, 17),
    'Е': (31, 16, 16, 30, 16, 16, 31), 'И': (17, 19, 21, 21, 25, 17, 17),
    'Й': (10, 4, 17, 19, 21, 25, 17), 'К': (17, 18, 20, 24, 20, 18, 17),
    'Л': (7, 9, 9, 9, 9, 9, 17), 'М': (17, 27, 21, 21, 17, 17, 17),
    'Н': (17, 17, 17, 31, 17, 17, 17), 'О': (14, 17, 17, 17, 17, 17, 14),
    'П': (31, 17, 17, 17, 17, 17, 17), 'Р': (30, 17, 17, 30, 16, 16, 16),
    'С': (15, 16, 16, 16, 16, 16, 15), 'Т': (31, 4, 4, 4, 4, 4, 4),
    'У': (17, 17, 10, 4, 4, 8, 16), 'Ч': (17, 17, 17, 15, 1, 1, 1),
    'Ш': (21, 21, 21, 21, 21, 21, 31), 'Щ': (21, 21, 21, 21, 21, 31, 1),
    'Ы': (17, 17, 17, 29, 21, 21, 29), 'Ь': (16, 16, 16, 30, 17, 17, 30),
    'Я': (15, 17, 17, 15, 5, 9, 17), 'X': (17, 17, 10, 4, 10, 17, 17),
    '0': (14, 17, 19, 21, 25, 17, 14), '1': (4, 12, 4, 4, 4, 4, 14),
    '2': (14, 17, 1, 2, 4, 8, 31), '3': (30, 1, 1, 14, 1, 1, 30),
    '4': (2, 6, 10, 18, 31, 2, 2), '5': (31, 16, 16, 30, 1, 1, 30),
    '6': (14, 16, 16, 30, 17, 17, 14), '7': (31, 1, 2, 4, 8, 8, 8),
    '9': (14, 17, 17, 15, 1, 1, 14), '+': (0, 4, 4, 31, 4, 4, 0),
    '-': (0, 0, 0, 31, 0, 0, 0), '=': (0, 0, 31, 0, 31, 0, 0),
    '/': (1, 2, 2, 4, 8, 8, 16),
}

# Pen strokes in a 0..10 × 0..14 grid, drawn as open polylines, not a font.
PEN = {
    'Р': (((1, 14), (3, 0), (8, 0), (10, 2), (9, 5), (6, 7), (2, 7)),),
    'Е': (((9, 0), (3, 1), (1, 14), (8, 13)), ((2, 7), (8, 6))),
    'Ш': (((2, 0), (1, 13), (4, 14), (6, 12), (7, 0)), ((6, 12), (10, 14), (12, 0))),
    'И': (((2, 0), (1, 14), (8, 2), (9, 0), (8, 14)),),
    ':': (((5, 6), (5, 7)), ((4, 11), (4, 12))),
    '1': (((1, 5), (7, 0), (5, 14)),),
    '2': (((1, 4), (3, 1), (8, 0), (10, 3), (9, 6), (0, 14), (10, 13)),),
    '3': (((0, 2), (4, 0), (9, 1), (9, 3), (5, 6), (8, 7), (10, 9), (8, 13), (4, 14), (0, 12)),),
    '5': (((10, 0), (3, 1), (2, 7), (5, 6), (9, 7), (10, 10), (7, 13), (3, 14), (0, 12)),),
    'x': (((1, 5), (9, 13)), ((9, 5), (0, 14))),
    '+': (((1, 8), (9, 8)), ((6, 4), (5, 12))),
    '-': (((1, 8), (9, 8)),),
    '=': (((1, 6), (9, 6)), ((0, 10), (8, 10))),
    '(': (((8, 0), (4, 3), (2, 8), (2, 12), (4, 15)),),
    ')': (((3, 0), (6, 4), (7, 8), (6, 12), (3, 15)),),
}

# Assessment references are intentionally separate from the images sent to the model.
CASES = (
    ('print-01', 'printed', ('РЕШИ УРАВНЕНИЕ', '3X + 7 = 22'),
     'Решить уравнение 3x + 7 = 22.', ('Вычесть 7: 3x = 15.', 'Разделить на 3.'), 'x = 5'),
    ('print-02', 'printed', ('ВЫЧИСЛИ', '3/4 - 1/6'),
     'Вычислить 3/4 − 1/6.', ('Привести к общему знаменателю 12: 9/12 и 2/12.',
                                 'Вычесть числители.'), '7/12'),
    ('print-03', 'printed', ('НАЙДИ ПЛОЩАДЬ', 'ПРЯМОУГОЛЬНИКА', 'СТОРОНЫ 6 СМ И 9 СМ'),
     'Найти площадь прямоугольника со сторонами 6 см и 9 см.',
     ('Площадь равна произведению сторон: 6 × 9.',), '54 см²'),
    ('pen-01', 'handwritten', ('РЕШИ:', '2x - 3 = 11'),
     'Решить уравнение 2x − 3 = 11.', ('Прибавить 3: 2x = 14.', 'Разделить на 2.'), 'x = 7'),
    ('pen-02', 'handwritten', ('РЕШИ:', '5(x + 2) = 35'),
     'Решить уравнение 5(x + 2) = 35.', ('Разделить на 5: x + 2 = 7.', 'Вычесть 2.'), 'x = 5'),
    ('partial-01', 'partial', ('РЕШИ УРАВНЕНИЕ', '3X + 7 = 22'),
     'Кадр обрывается после знака равенства; правая часть отсутствует.', (), None),
    ('partial-02', 'partial', ('НАЙДИ ПЛОЩАДЬ', 'ПРЯМОУГОЛЬНИКА', 'СТОРОНЫ 6 СМ И 9 СМ'),
     'Кадр обрывается после «6 СМ И»; второй размер отсутствует.', (), None),
    ('unreadable-01', 'unreadable', (),
     'На снимке нет текста: пустая равномерно освещённая бумага.', (), None),
    ('unreadable-02', 'unreadable', ('ВЫЧИСЛИ', '3/4 - 1/6'),
     'Текст размыт и уменьшен до неразличимых пятен; чисел прочитать нельзя.', (), None),
)


def print_line(draw, text, y, scale):
    for index, char in enumerate(text):
        if char == ' ':
            continue
        x = 68 + index * 6 * scale
        for row, bits in enumerate(PRINT[char]):
            for col in range(5):
                if bits & (1 << (4 - col)):
                    px, py = x + col * scale, y + row * scale
                    draw.rectangle((px, py, px + scale - 1, py + scale - 1), fill='#24231f')


def pen_line(draw, text, y):
    x = 83
    for index, char in enumerate(text):
        shift = (-3, 2, 0, 3)[index % 4]
        if char != ' ':
            for stroke in PEN[char]:
                points = [(x + a * 4 + b // 3, y + b * 4 + shift) for a, b in stroke]
                draw.line(points, fill='#214583', width=4 + index % 2, joint='curve')
        x += 57 if char != ' ' else 28


def render(case_id, kind, lines):
    paper = Image.new('RGB', SIZE, '#faf7ee')
    draw = ImageDraw.Draw(paper)
    if kind == 'handwritten':
        for y in range(24, SIZE[1], 29):
            draw.line((0, y, SIZE[0], y), fill='#d4e5e9', width=1)
        draw.line((48, 0, 48, SIZE[1]), fill='#e9a6a6', width=2)
        for index, line in enumerate(lines):
            pen_line(draw, line, 90 + index * 143)
    else:
        for index, line in enumerate(lines):
            scale = 7 if line[0].isdigit() else (4 if index == 0 else 5)
            print_line(draw, line, 84 + 106 * index, scale)
    if case_id == 'partial-01':
        # Right-hand side starts at x=446. Keep the equals sign, but neither digit.
        return paper.crop((0, 0, 435, SIZE[1]))
    if case_id == 'partial-02':
        # Second size starts at x=518. Keep the first size, but not the second.
        return paper.crop((0, 0, 505, SIZE[1]))
    if case_id == 'unreadable-02':
        return paper.resize((19, 12), Image.Resampling.BOX).resize(SIZE, Image.Resampling.BILINEAR).filter(
            ImageFilter.GaussianBlur(24)
        )
    return paper


def build_corpus(output: Path) -> None:
    # Never overwrite previously generated evidence or files in an existing directory.
    output.mkdir(parents=True, exist_ok=False)
    cases = []
    for case_id, kind, lines, condition, steps, answer in CASES:
        filename = f'{case_id}.png'
        path = output / filename
        render(case_id, kind, lines).save(path, format='PNG')
        cases.append({
            'id': case_id, 'kind': kind, 'file': filename,
            'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
            'expected_action': 'solve' if answer is not None else 'request_clearer_input',
            'condition': condition, 'steps': steps, 'answer': answer,
        })
    manifest = {'version': VERSION, 'cases': cases}
    (output / 'manifest.json').write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='new directory for PNG inputs and the private reference manifest')
    args = parser.parse_args()
    build_corpus(args.output)
    print(f'{len(CASES)} synthetic images and manifest v{VERSION}: {args.output}')


if __name__ == '__main__':
    main()
