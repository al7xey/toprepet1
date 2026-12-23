from django.db import migrations, models
import django.db.models.deletion
import core.ids


class Migration(migrations.Migration):
    dependencies = [('tutors', '0016_pro_catalog_observation')]
    operations = [
        migrations.CreateModel(
            name='ProMaterialDraft',
            fields=[
                ('id', core.ids.ShortIdField(max_length=40, prefix='pmd', serialize=False)),
                ('request_key', models.UUIDField()),
                ('kind', models.CharField(max_length=12)),
                ('topic', models.CharField(max_length=120)),
                ('level', models.CharField(max_length=80)),
                ('goal', models.CharField(max_length=240)),
                ('body', models.TextField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('tutor', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='pro_material_drafts', to='tutors.tutor')),
            ],
            options={'ordering': ['-updated_at', 'pk'], 'constraints':[models.UniqueConstraint(fields=['tutor','request_key'], name='one_pro_material_per_request')]},
        ),
    ]
