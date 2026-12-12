import hashlib
import json
from collections import Counter
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, ImageChops

from assistant.photos import prepare_photo
from scripts.photo_quality_corpus import VERSION, build_corpus


def test_photo_corpus_is_reproducible_and_has_reference_cases(tmp_path):
    first, second = tmp_path / 'first', tmp_path / 'second'
    build_corpus(first)
    build_corpus(second)
    manifest = json.loads((first / 'manifest.json').read_text(encoding='utf-8'))
    assert manifest['version'] == VERSION
    cases = manifest['cases']
    assert Counter(case['kind'] for case in cases) == {
        'printed': 3, 'handwritten': 2, 'partial': 2, 'unreadable': 2,
    }
    assert len({case['id'] for case in cases}) == len(cases)
    assert len({case['sha256'] for case in cases}) == len(cases)
    assert {path.name for path in first.iterdir()} == {'manifest.json'} | {case['file'] for case in cases}

    for case in cases:
        assert case['file'] == case['id'] + '.png'
        assert case['condition']
        raw = (first / case['file']).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == case['sha256']
        assert raw == (second / case['file']).read_bytes()

        # Include the same image preprocessing as the photo upload endpoint, not a model call.
        encoded = prepare_photo(SimpleUploadedFile(case['file'], raw, 'image/png'))
        with Image.open(BytesIO(encoded)) as image:
            assert image.format == 'JPEG'
            assert 0 < image.width <= 1600 and 0 < image.height <= 1600
            assert not image.getexif()

        if case['kind'] in {'printed', 'handwritten'}:
            assert case['expected_action'] == 'solve' and case['steps'] and case['answer']
        else:
            assert case['expected_action'] == 'request_clearer_input'
            assert case['steps'] == [] and case['answer'] is None

    assert (first / 'manifest.json').read_bytes() == (second / 'manifest.json').read_bytes()
    with pytest.raises(FileExistsError):
        build_corpus(first)
    assert json.loads((first / 'manifest.json').read_text(encoding='utf-8')) == manifest


@pytest.mark.parametrize(('partial', 'full', 'next_glyph_x'), [
    ('partial-01', 'print-01', 446),
    ('partial-02', 'print-03', 518),
])
def test_cropped_photos_do_not_leak_the_missing_data(tmp_path, partial, full, next_glyph_x):
    output = tmp_path / 'corpus'
    build_corpus(output)
    with Image.open(output / f'{partial}.png') as cropped, Image.open(output / f'{full}.png') as complete:
        assert cropped.width < next_glyph_x < complete.width
        assert cropped.height == complete.height
        assert ImageChops.difference(cropped, complete.crop((0, 0, *cropped.size))).getbbox() is None
        # The missing glyph exists in the full reference but starts outside the submitted frame.
        missing = complete.crop((next_glyph_x, 190, complete.width, 370)).convert('L')
        assert missing.getextrema()[0] < 100


def test_unreadable_examples_do_not_preserve_print_contrast(tmp_path):
    output = tmp_path / 'corpus'
    build_corpus(output)
    for name in ('unreadable-01', 'unreadable-02'):
        with Image.open(output / f'{name}.png') as image:
            low, high = image.convert('L').getextrema()
            assert low >= 200
            assert high - low <= 35
