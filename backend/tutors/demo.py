"""Known fixture identifiers, shared by public selection and release checks."""
import json
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def demo_tutor_ids():
    fixture = Path(__file__).with_name('fixtures') / 'demo_tutors.json'
    return frozenset(row['id'] for row in json.loads(fixture.read_text(encoding='utf-8')))
