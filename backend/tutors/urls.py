from django.urls import path

from .pro_materials import ProMaterialsView, ProMaterialView
from .pro_stats import ObserveTutorStatsView, ProProfileStatsView
from .profile_stats import ProfileStatsView
from .contact_preview import ContactPreviewView
from . import views
from .favorites import FavoriteTutorView, FavoriteTutorsView
from .visibility import MyTutorVisibilityView

urlpatterns = [
    path("me/favorites", FavoriteTutorsView.as_view()),
    path("me/favorites/<str:tutor_id>", FavoriteTutorView.as_view()),
    path("documents/<str:document_id>/file", views.DocumentFileView.as_view()),
    path('tutors', views.TutorListView.as_view()),
    path('tutors/<str:tutor_id>', views.TutorDetailView.as_view()),
    path('tutors/<str:tutor_id>/slots', views.TutorSlotsView.as_view()),
    path('tutor-stats/observe', ObserveTutorStatsView.as_view()),
    path('tutor/profile/stats/pro', ProProfileStatsView.as_view()),
    path('tutor/pro-materials', ProMaterialsView.as_view()),
    path('tutor/pro-materials/<str:draft_id>', ProMaterialView.as_view()),
    path('tutor/profile/stats', ProfileStatsView.as_view()),
    path('tutor/profile/contacts', ContactPreviewView.as_view()),
    path('tutor/profile', views.MyProfileView.as_view()),
    path('tutor/profile/submit', views.SubmitProfileView.as_view()),
    path('tutor/profile/visibility', MyTutorVisibilityView.as_view()),
    path('tutor/schedule', views.WeekView.as_view()),
    path('tutor/schedule/exceptions', views.ExceptionsView.as_view()),
    path('tutor/schedule/exceptions/<str:date>', views.ExceptionDetailView.as_view()),
    path('tutor/photo', views.PhotoView.as_view()),
    path('tutor/documents/<str:document_id>/replace', views.DocumentReplaceView.as_view()),
    path('tutor/documents/<str:document_id>', views.DocumentDetailView.as_view()),
    path('tutor/documents', views.DocumentsView.as_view()),
]
