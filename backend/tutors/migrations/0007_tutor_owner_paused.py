from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('tutors', '0006_tutor_study_topic_keys')]
    operations = [
        migrations.AddField(
            model_name='tutor',
            name='owner_paused',
            field=models.BooleanField(default=False),
        ),
    ]
