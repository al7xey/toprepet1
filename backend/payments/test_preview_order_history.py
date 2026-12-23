from uuid import uuid4

import pytest

from .preview_orders import new_order
from .test_preview_orders import identity


@pytest.mark.django_db
@pytest.mark.parametrize('role,sku', [('student','plus'), ('tutor','pro')])
def test_owner_history_is_paginated_and_exact_links_cannot_access_other_orders(settings, role, sku):
    settings.PRO_SANDBOX = settings.PLUS_PREVIEW = True
    owner, api = identity(role)
    foreign, other = identity(role)
    rows = []
    for _ in range(16):
        order = new_order(owner,sku,uuid4())
        order.status='cancelled'
        order.save(update_fields=['status'])
        rows.append(str(order.pk))
    outsider = new_order(foreign,sku,uuid4())
    path = '/me/preview-orders/'+sku
    first = api.get_ok(path+'/history')
    assert first['hasNext'] and [r['id'] for r in first['items']] == list(reversed(rows[1:]))
    last = api.get_ok(path+'/history?page=2')
    assert not last['hasNext'] and [r['id'] for r in last['items']]==rows[:1]
    assert api.get_ok(path+'?order='+rows[0])['id']==rows[0]
    assert api.call('get',path+'?order='+str(outsider.pk)).status_code==404
    assert other.call('get',path+'?order='+rows[1]).status_code==404
    assert api.call('get',path+'?order=not-an-order').status_code==404
    assert api.call('get',path+'/history?page=-1').status_code==400
    wrong='/me/preview-orders/'+('pro' if sku=='plus' else 'plus')+'/history'
    assert api.call('get',wrong).status_code==403
    settings.PRO_SANDBOX = settings.PLUS_PREVIEW = False
    assert api.call('get',path+'/history').status_code==404
