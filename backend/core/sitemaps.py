"""Live sitemap of indexable database entities, not build-time demo fixtures."""
from xml.etree import ElementTree as ET

import logging

from django.http import Http404, HttpResponse
from django.views.decorators.http import require_safe

from learning.topics import published_topics
from tutors.placement import visible_tutors

ORIGIN = 'https://toprepet.ru'
SITEMAP_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9'
SITEMAP_PAGE_SIZE = 50_000
log = logging.getLogger(__name__)


def entries(kind):
    if kind == 'profiles':
        # The catalog policy is shared; do not index profiles with no recipient.
        return (visible_tutors().filter(user__is_active=True).exclude(user__role='admin')
                .order_by('pk').values_list('pk', flat=True))
    if kind == 'topics':
        return (published_topics().filter(demo=False)
                .order_by('subject_key', 'slug').values_list('subject_key', 'slug'))
    raise Http404


def xml_response(root_name, item_name, paths):
    root = ET.Element(root_name, xmlns=SITEMAP_NAMESPACE)
    for path in paths:
        ET.SubElement(ET.SubElement(root, item_name), 'loc').text = ORIGIN + path
    response = HttpResponse(ET.tostring(root, encoding='utf-8', xml_declaration=True), content_type='application/xml; charset=utf-8')
    response['Cache-Control'] = 'no-store'
    return response


@require_safe
def live_sitemap(_request, kind):
    records = entries(kind)
    if records.count() > SITEMAP_PAGE_SIZE:
        # Keep valid XML at the protocol limit and make growth visible in ops.
        log.warning('sitemap_capacity_reached kind=%s', kind)
    page = records[:SITEMAP_PAGE_SIZE]
    paths = (f'/teachers/{pk}/' for pk in page) if kind == 'profiles' else (
        f'/learn/{subject}/{slug}/' for subject, slug in page
    )
    return xml_response('urlset', 'url', paths)
