# Private iPhone catalogue

The hosted service replaces the temporary Mac tunnel. See [deployment and rollback](deploy.md). Keep EXPO_PUBLIC_ORACLE_PHONE off for shared builds. The flag selects western Singapore nearby reads and supported detail lookups on a paired device. It grants no access.

The collector reads the [restricted Oracle view](reader.sql) as HUNGRY_PHONE_READER. Only the collector has the encrypted wallet and reader credentials. The publication query still uses Hungry's Oracle-hosted PostgreSQL database for canonical IDs, display rights, sale restrictions, closures and hours. The collector matches licence, postal code, outlet, dish and price before publishing a snapshot. Never infer an exhaustive menu or verified taste from this subset.

The app sends rounded coordinates to the nearby endpoint. It checks actual distance and taste locally. The 500-row nearby sample caps each outlet at 16 items. A separate detail request can retrieve all eligible matched items for one venue. Snapshots older than ten minutes fail closed. Hours evidence older than five minutes requires revalidation.

Pair a signed build through its app container with a private hungry-phone.json in Library/Caches. Only the fixed HTTPS host and prefix are accepted. On first read the app stores the secret in device-only Keychain and removes the handoff file. Use a new random bearer for replacement devices and revoke the old digest. Never bundle access files in a binary or add them to source control.

The VM timer and web service outlive a Mac shutdown. They still require monitoring and rotation. Renew the Oracle reader before 8 December 2027, the phone pairing before 13 December 2027 and the wallet certificate before 12 December 2031. Development provisioning is separate and expires 18 December 2026. Verify each renewal directly. Preserve the service route across gateway deployments.

- Phone pilot dietary evidence · Only exact matches listed in approved.sql receive menu-based beef_free. Evolving recipes and shared preparation prevent allergy guarantees. Recheck source declarations before expansion and replace this manually reviewed list with dated, item-level Oracle evidence when available.
