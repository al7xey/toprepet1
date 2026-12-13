from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('tutors', '0010_merge_document_rejection')]
    operations = [
        migrations.AddField(
            model_name='tutordocument', name='revision',
            field=models.PositiveIntegerField(default=1),
        ),
    ]
