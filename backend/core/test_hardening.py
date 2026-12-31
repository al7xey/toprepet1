import io
import pytest
from django.core.management import call_command
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.db.models.functions import Collate
from core.expressions import UnicodeLower
from django.test.utils import CaptureQueriesContext
from PIL import Image
from conftest import Api
from tutors.models import Tutor


@pytest.fixture
def demo(db):
    call_command('seed_demo', verbosity=0)


def test_false_boolean_does_not_approve_profile(demo):
    Tutor.objects.filter(pk='ekaterina-morozova').update(status='review')
    client = Api()
    client.login_as('admin@toprepet.ru')
    assert client.post_ok('/admin/profiles/ekaterina-morozova', {'approve': 'false', 'note': 'Исправьте описание'})['status'] == 'hidden'
    Tutor.objects.filter(pk='ekaterina-morozova').update(status='review')
    assert client.call('post', '/admin/profiles/ekaterina-morozova', {'approve': {'x': 1}}).status_code == 400


def test_origin_compares_scheme_as_well_as_host(demo):
    evil = Api(HTTP_ORIGIN='http://testserver')
    assert evil.post('/auth/login', {'email': 'a@b.ru', 'password': 'wrong'}, format='json', secure=True).status_code == 403


def test_catalog_query_count_is_bounded(demo):
    client = Api()
    with CaptureQueriesContext(connection) as one:
        assert client.get_ok('/tutors', {'limit': 1})['items']
    with CaptureQueriesContext(connection) as many:
        assert len(client.get_ok('/tutors', {'limit': 50})['items']) > 1
    assert len(many) <= len(one) + 1


def test_catalog_cyrillic_and_zero_price_filter(demo):
    client = Api()
    assert client.get_ok('/tutors', {'query': 'ЕКАТЕРИНА'})['items']
    assert client.get_ok('/tutors', {'subject': 'Английский язык'})['items']
    assert client.get_ok('/tutors', {'priceMax': 0})['total'] == 0


def test_catalog_finds_mixed_alphabet_names_without_diacritics(api, demo):
    tutor_id = 'ekaterina-morozova'
    Tutor.objects.filter(pk=tutor_id).update(name='АЛЁНА Young')
    result = api.get_ok('/tutors', {'query': 'алена YOUNG'})
    assert [item['id'] for item in result['items']] == [tutor_id]


def test_catalog_case_normalization_under_posix_collation(demo):
    if connection.vendor != 'postgresql':
        pytest.skip('PostgreSQL collation regression')
    tutor = Tutor.objects.filter(pk='ekaterina-morozova')
    tutor.update(name='АЛЁНА Young')
    # Reproduce the release problem even when CI's database uses a UTF-8 locale.
    name, = tutor.values_list(UnicodeLower(Collate('name', 'C')), flat=True)
    assert name == 'алёна young'


@pytest.mark.parametrize('end', ['24:01', '24:59', '25:00'])
def test_invalid_midnight_is_rejected(demo, end):
    client = Api()
    client.login_as('ekaterina@toprepet.ru')
    assert client.call('put', '/tutor/schedule', {'days': [{'weekday': 1, 'intervals': [{'from': '23:00', 'to': end}]}]}).status_code == 400


def test_photos_are_resized_and_metadata_removed(demo, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    client = Api()
    client.login_as('olga@mail.ru')
    buffer = io.BytesIO()
    source = Image.new('RGB', (2000, 1000), 'blue')
    exif = source.getexif()
    exif[270] = 'private'
    source.save(buffer, 'JPEG', exif=exif)
    assert client.post('/me/photo', {'file': SimpleUploadedFile('photo.jpg', buffer.getvalue(), 'image/jpeg')}, format='multipart').status_code == 200
    with Image.open(next(tmp_path.rglob('*.jpg'))) as image:
        assert image.width == 1600 and not image.getexif()


@pytest.mark.parametrize(('image_format', 'ext'), [
    ('JPEG', 'jpg'), ('PNG', 'png'), ('WEBP', 'webp'), ('BMP', None), ('TIFF', None),
])
def test_profile_photo_only_opens_supported_formats(api, demo, settings, tmp_path, image_format, ext):
    from unittest.mock import patch

    settings.MEDIA_ROOT = tmp_path
    api.login_as('olga@mail.ru')
    original = api.get_ok('/auth/me')['photo']
    buffer = io.BytesIO()
    Image.new('RGB', (12, 8), 'green').save(buffer, image_format)
    # The bytes, not a filename or Content-Type, determine the permitted decoder.
    upload = SimpleUploadedFile('avatar.png', buffer.getvalue(), 'image/png')
    with patch('services.images.Image.open', wraps=Image.open) as open_image:
        result = api.post('/me/photo', {'file': upload}, format='multipart')
    if ext:
        assert result.status_code == 200 and result.json()['photo'].endswith('.' + ext)
        with Image.open(next(tmp_path.rglob('*.' + ext))) as saved:
            assert (saved.format, saved.size) == (image_format, (12, 8))
    else:
        assert result.status_code == 400
        assert api.get_ok('/auth/me')['photo'] == original
        assert not any(path.is_file() for path in tmp_path.rglob('*'))
    # Rejecting unsupported files *after* sniffing them would activate extra decoders.
    assert set(open_image.call_args.kwargs.get('formats', ())) == {'JPEG', 'PNG', 'WEBP'}


def test_booking_retry_header_is_allowed_in_cors(demo):
    client = Api()
    response = client.options('/bookings', HTTP_ACCESS_CONTROL_REQUEST_METHOD='POST', HTTP_ACCESS_CONTROL_REQUEST_HEADERS='content-type,idempotency-key')
    assert response.status_code == 200
    assert 'idempotency-key' in response.headers['Access-Control-Allow-Headers'].lower()


def test_seed_demo_refuses_production(settings, db):
    from django.core.management.base import CommandError
    settings.DEBUG = False
    settings.TESTING = False
    with pytest.raises(CommandError):
        call_command('seed_demo')
    from payments.providers import get_provider
    from core.errors import ApiError
    settings.PAYMENT_PROVIDER = 'fake'
    with pytest.raises(ApiError) as error:
        get_provider()
    assert error.value.status_code == 503
