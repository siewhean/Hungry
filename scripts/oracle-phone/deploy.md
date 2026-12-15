# Hosted phone feed

The private HTTPS endpoints are `POST https://api.usehungry.com/hungry-phone/v1/nearby` and `POST https://api.usehungry.com/hungry-phone/v1/detail`. Detail accepts exactly one dishId or venueId and returns every approved matched dish for that outlet. Valid unknown IDs return an empty items array. Existing Cloudflare ingress forwards to a dedicated Kong service on the Hungry production network. No host port is published. Preserve the service fragment in `deploy-route.yml` when regenerating the production Kong file. Verify the file with Kong's configuration parser before applying changes. The 13 December rollout appended the route to the bind-mounted file and loaded the validated configuration via the loopback admin API. Existing services were left running.

## Runtime

* The root-owned installation lives in `/opt/hungry-phone` with mode 0700. The Docker build context is the separate `src` directory containing only the Dockerfile, Python source and publication SQL. Never build with the parent directory as context.
* The enabled `hungry-phone-refresh.timer` runs a oneshot service after boot and 90 seconds after each completion. It obtains publication eligibility and operating data through an existing PostgreSQL maintenance connection using a fixed read-only transaction. It then runs a non-root disposable reader with the restricted HUNGRYDB view, mTLS wallet and no direct Docker access. The reader supplies dish names, prices, coordinates and taste vectors. It publishes by atomic rename only on success.
* The `hungry-phone-web` container uses a read-only root and an isolated read-only web directory. It reads only a bearer digest, expiry and the matched feed. The live token is distributed separately to the paired app. Authorization expires after one year for this pairing. A stale snapshot is refused after 600 seconds. The service restarts automatically after host reboots unless explicitly stopped.
* This is a single-host service. Existing PostgreSQL publication data is required. There is no multi-region failover or dedicated request quota.

## Operation

Use `systemctl list-timers hungry-phone-refresh.timer`, `journalctl -u hungry-phone-refresh.service -n 12` and `docker logs --tail 10 hungry-phone-web` on the VM. Check for advancing source timestamps and successful response counts. Verify a POST with an invalid bearer returns 401 and a paired request returns 200, private/no-store and a recent HUNGRYDB snapshot. Keep tokens out of logs, command lines and app bundles.

Build each target with `docker build --target reader -t hungry-phone-reader:1 -f src/deploy.Dockerfile src` and the equivalent web target tagged hungry-phone-web:5. Keep server-side scripts and source root owned. Install the supplied service and timer as `hungry-phone-refresh.service` and `hungry-phone-refresh.timer`. The secret directory contains only ewallet.pem and tnsnames.ora. Reader credentials reside in root-only reader.env with the wallet mounted at /wallet. Never place an ADMIN password on the VM. Runtime directories reader, secret and web are accessible to UID 38991. Start the reader successfully before running deploy-web.sh.

For lost-device revocation, stop only hungry-phone-web. Generate a new random device token and replace web/access.json with the lowercase SHA-256 hex digest of the entire Authorization header value (including the Bearer prefix and space), under the key digest, and the new Unix expiry under expires. Restore file ownership and permissions, restart the web container, verify rejection of old access, and pair the new credentials separately.

To roll back, disable and stop the timer, stop the two phone services and remove only the hungry-phone service block from the current Kong config. Validate and reload through the existing local admin channel, preserving unrelated routes. Do not blindly restore a historical Kong file over later changes. Retire the reader and wallet separately when permanently decommissioning.
