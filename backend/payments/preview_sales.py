"""Pause new sandbox sales without switching off already-issued product rights."""
import os

from django.conf import settings

from core.errors import ApiError


def accepting(product):
    if product not in ('pro','plus'):
        return False
    feature = settings.PRO_SANDBOX if product=='pro' else settings.PLUS_PREVIEW
    return bool(feature and os.environ.get('TOPREPET_PREVIEW_'+product.upper()+'_SALES','1')=='1')


def require_sales(product):
    if not accepting(product):
        raise ApiError('Новые покупки временно недоступны. Ранее выданный доступ сохраняется.',409)
