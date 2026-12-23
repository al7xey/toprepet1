from django.apps import AppConfig


class Config(AppConfig):
    name = 'tutors'


    def ready(self):
        from django.contrib.auth import get_user_model
        from django.db.models.signals import post_save,post_delete,pre_delete
        from payments.models import ProAccess
        from .models import Tutor
        from .catalog_outcomes import on_tutor,on_access,on_user
        post_save.connect(on_tutor,sender=Tutor,dispatch_uid='local_catalog_tutor')
        post_delete.connect(on_tutor,sender=Tutor,dispatch_uid='local_catalog_tutor_removed')
        post_save.connect(on_access,sender=ProAccess,dispatch_uid='local_catalog_access')
        post_delete.connect(on_access,sender=ProAccess,dispatch_uid='local_catalog_access_removed')
        post_save.connect(on_user,sender=get_user_model(),dispatch_uid='local_catalog_owner')
        pre_delete.connect(on_user,sender=get_user_model(),dispatch_uid='local_catalog_owner_removed')
