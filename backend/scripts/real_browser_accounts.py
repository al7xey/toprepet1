"""Provision unique synthetic credentials inside e2e.sh's disposable SQLite DB only."""
import json
import os
import secrets
from pathlib import Path
from uuid import uuid4
from django.contrib.auth import get_user_model
from django.conf import settings
from django.db import transaction

folder = Path(os.environ['E2E_FIXTURE_DIR']).resolve()
database = settings.DATABASES['default']
if not (settings.DEBUG and folder.name.startswith('toprepet-e2e-') and
        database['ENGINE']=='django.db.backends.sqlite3' and
        Path(database['NAME']).resolve()==folder/'e2e.sqlite3' and
        folder.stat().st_mode & 0o077 == 0):
    raise RuntimeError('Disposable private SQLite fixture required')

accounts={}
with transaction.atomic():
    for role in ('student','tutor','admin'):
        user=get_user_model().objects.get(pk='u-'+role,role=role)
        user.email=f'{uuid4()}@example.invalid'
        password=secrets.token_urlsafe(32)
        user.set_password(password)
        user.save(update_fields=['email','password'])
        accounts[role]={'email':user.email,'password':password}
fd=os.open(folder/'accounts.json',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as stream:
    json.dump(accounts,stream)
