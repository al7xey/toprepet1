from django.urls import path

from . import views
from .privacy import AccountDataView, AccountDeletionRequestView

urlpatterns = [
    path('auth/role', views.SwitchRoleView.as_view()),
    path('auth/me', views.MeView.as_view()),
    path('me', views.MeView.as_view()),
    path('auth/login', views.LoginView.as_view()),
    path('auth/yandex', views.YandexView.as_view()),
    path('auth/signup', views.SignupView.as_view()),
    path('auth/logout', views.LogoutView.as_view()),
    path('auth/password-reset', views.PasswordResetView.as_view()),
    path('auth/password-reset/confirm', views.PasswordResetConfirmView.as_view()),
    path('auth/verify/resend', views.ResendVerificationView.as_view()),
    path('auth/verify', views.VerifyEmailView.as_view()),
    path('me/onboarding', views.OnboardingView.as_view()),
    path('me/photo', views.MePhotoView.as_view()),
    path('me/password', views.MePasswordView.as_view()),
    path('me/data/export', AccountDataView.as_view(), {'action': 'export'}),
    path('me/data/delete-request', AccountDeletionRequestView.as_view(), {'action': 'delete-request'}),
]
