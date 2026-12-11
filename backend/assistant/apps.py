from django.apps import AppConfig


class Config(AppConfig):
    name = 'assistant'

    def ready(self):
        from . import photos  # noqa: F401 — register private file cleanup on thread deletion
