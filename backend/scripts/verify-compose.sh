#!/usr/bin/env bash
# Validate normalized config, without a daemon, database or API keys.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose config --format json | jq -e '
  def private_mount($root):
    [.volumes[]? | select(.target == $root)] as $mounts |
    ($mounts | length) == 1
    and ($mounts[0] | .type == "volume" and .source == "private-media" and .read_only != true);

  .services.api as $api |
  .services["photo-worker"] as $worker |
  ($api.environment.PRIVATE_MEDIA_ROOT == "/app/private-media")
  and ($api.environment.DATABASE_URL | startswith("postgres://"))
  and ($api.environment.ASSISTANT_PHOTO_PROVIDER == "stub")
  and ($api.environment.GIGACHAT_AUTH_KEY == "")
  and ($api.environment == $worker.environment)
  and ($api.build.context == $worker.build.context)
  and ($api | private_mount($api.environment.PRIVATE_MEDIA_ROOT))
  and ($worker | private_mount($api.environment.PRIVATE_MEDIA_ROOT))
  and (.services.jobs.environment == $api.environment)
  and (.services.jobs | private_mount($api.environment.PRIVATE_MEDIA_ROOT))
  and ($worker.command == ["python", "manage.py", "process_photos"])
  and ($worker.depends_on.api != null)
  and (($worker.ports // []) | length == 0)
'
