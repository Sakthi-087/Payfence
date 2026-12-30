# PayFence backup and disaster recovery

**Pre-launch procedure, not a completed infrastructure restore.** No automated production backup, new recovery project, or public deployment is provisioned. Production remains locked. Target recovery point (RPO): 24 hours. Target recovery time (RTO): 4 hours. Validate both in a timed, separate-project drill before launch.

## 1. Select the supported backup mechanism

Supabase's Free plan requires independent logical exports for off-site recovery. For a public launch prefer provider-managed daily backups with approved billing, or a funded encrypted export and verified restore process. Follow the current [Supabase CLI backup and restore procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) and [backup limitations](https://supabase.com/docs/guides/platform/backups). No database password, connection string, user record or dump belongs in Git, ChatGPT, CI, shared storage or normal application logs.

- Use a trusted workstation and an encrypted local filesystem outside the repository. Install the official Supabase CLI, PostgreSQL client and maintained OpenSSL 3 release; verify the CLI command syntax using its help. The backup script does **not** install software, connect to Supabase or execute SQL.
- In the verified source project, independently check deployment identity, stop new user writes **including direct database API and Auth changes**, pause renewal scheduling and sending, wait for in-flight work or reconcile it, and prevent concurrent DDL/migrations. The delivery pause alone is not a database write freeze. A live-source freeze procedure needs separate production review; for the first drill use **only disposable fixtures** in a dedicated isolated source.
- Following the provider guide, export role definitions as `roles.sql`, schema as `schema.sql`, data as `data.sql` (COPY format), and migration history as `history_schema.sql` and `history_data.sql`. Confirm Auth users/identities are included, managed schema customizations are accounted for, and any required non-database configuration is separately recoverable. The provider documents exceptions for managed schemas/roles, storage objects and root encryption keys. PayFence does not currently use Storage or Vault for customer records.
- While still frozen, run [recovery-inventory.sql](recovery-inventory.sql) in the correct SQL editor. Save **only the JSON value** from its single `inventory` column as `inventory.json` in the export directory. This read-only inventory checks 13 current-schema invariants and counts Auth users/identities, subscriptions, preferences, outbox states/consent and operational heartbeat rows. It includes migration versions but no identities, provider IDs or customer records. It is an operator-captured consistency check, not proof that separate dump invocations shared a transaction snapshot. If any check is false or the export failed, stop. Keep the directory limited to exactly these six nonempty files.

## 2. Encrypt and authenticate the set

The offline scripts use the standard OpenSSL CMS format: AES-256-GCM authenticated encryption, RSA-OAEP/SHA-256 key wrapping, and a separately signed encrypted manifest containing the source reference, code commit, capture time, size and SHA-256 of each file. No key generation or private-key upload occurs in normal use. The optional synthetic drill uses disposable keys only.

Use two distinct operator-controlled RSA certificates (3072-bit or stronger): a backup-signing certificate and a recovery-encryption certificate. Keep encrypted PKCS#8 private keys, strong unique passphrases, and independent trusted certificate copies/fingerprints separately from the backup set. On the backup workstation only the public recovery certificate and the signing private key are needed; the recovery private key belongs in an offline recovery location. See [OpenSSL CMS](https://docs.openssl.org/3.5/man1/openssl-cms/) and [password handling](https://docs.openssl.org/3.5/man1/openssl-passphrase-options/). Do not accept a certificate bundled with an untrusted backup as the trust anchor. Verify certificate fingerprints out of band before use.

For a trusted operator who has **already** securely created these keys, use temporary environment variable `PAYFENCE_SIGNER_KEY_PASSWORD` for the signing key password (enter locally with a hidden prompt; never put the value in a command, config file or chat). Use an exclusive workstation session: other local processes with sufficient privileges may inspect environment variables. Clear it immediately afterward.

```bash
npm run backup:seal -- --confirm-local-seal SOURCE_PROJECT_REF FULL_GIT_COMMIT_SHA RECIPIENT_CERT_PEM SIGNER_CERT_PEM SIGNER_ENCRYPTED_KEY_PEM EXPORT_DIR NEW_SEALED_DIR
```

All input/output/key paths must be outside the repository; quote paths containing spaces. The output directory must not exist and its parent must exist. The script refuses missing/extra/symlink files, invalid source/commit/inventory and bad keys. It encrypts the exports and signs the manifest without creating another plaintext copy; it does not delete the original exports. The source reference and commit are operator assertions, not checked against a provider session. Preserve the encrypted set and independent pinned certificates in a separate access-controlled location; protect encrypted/unencrypted source media and remove temporary plaintext under the approved retention policy. A seal alone is not verified recovery.

## 3. Verify on the recovery workstation

With the trusted recipient and signer certificates independently obtained, recovery encrypted private key, and temporary locally-entered `PAYFENCE_RECOVERY_KEY_PASSWORD`:

```bash
npm run backup:verify -- --confirm-local-verify SOURCE_PROJECT_REF RECIPIENT_CERT_PEM RECIPIENT_ENCRYPTED_KEY_PEM TRUSTED_SIGNER_CERT_PEM SEALED_DIR
```

The script decrypts only into streams/memory, verifies the pinned signer against the signed manifest (not a CA or a certificate supplied by the archive), confirms plaintext lengths and SHA-256, validates the encrypted inventory, and discards plaintext without writing a decrypted copy. It returns nonzero for corruption, incorrect password/key, missing files, wrong source, or invalid metadata. An otherwise intact backup older than 24 hours is separately reported as outside the recovery-point target (exit 1); a refused/incomplete check exits 2. Do not confuse cryptographic integrity with completeness of the original SQL export.

Use `npm run test:backup-drill` for a real **synthetic encryption/integrity round trip** with OpenSSL (tested on 3.5); it generates temporary encrypted RSA keys and fictional SQL, tests wrong keys/signers/passwords, tampering, truncation, file substitution, mismatched inventory and overwrite refusal, then cleans up. It never runs SQL, contacts a provider, uses real credentials or proves PostgreSQL restoration.

## 4. Isolated database restore gate

A full database restore must be performed with the provider-approved procedure in a **new, explicitly identified recovery project** or isolated local Supabase environment. Do not point any restore command or Worker at an existing staging/production project. No restore command is automated by these scripts.

1. Confirm the destination is separate from the source, existing staging and production, empty, private, compatible Postgres/Auth versions, and has no Worker connection, public routes, SMTP/Brevo credentials, scheduled jobs or active queue consumers. Verify the project reference in its dashboard and connection details. Do not create a paid project without approval.
2. Verify the signed backup first. On the trusted encrypted recovery disk, decrypt the verified CMS members into a fresh working directory using the OpenSSL CMS procedure (`openssl cms -decrypt -inform DER -recip RECIPIENT_CERT_PEM -inkey RECIPIENT_ENCRYPTED_KEY_PEM -in MEMBER.cms -out NEW_FILE`). Never pipe a potentially unauthenticated plaintext stream into a database. Use only successfully verified files, protected separate paths and the correct recovery key. Refuse overwrite. Follow Supabase's documented transaction/stop-on-error restore and separate migration-history procedure, including its treatment of managed schema changes and trigger handling. No ad-hoc `DROP`, reset, or direct import to an existing project.
3. While the recovery environment is frozen, run recovery-inventory.sql there. Save its JSON as a separate file outside the repo. Compare that inventory with the signed source backup:
   ```bash
   npm run backup:verify -- --confirm-local-verify SOURCE_PROJECT_REF RECIPIENT_CERT_PEM RECIPIENT_ENCRYPTED_KEY_PEM TRUSTED_SIGNER_CERT_PEM SEALED_DIR RESTORED_INVENTORY_JSON
   ```
   Counts, all checks and migration versions must agree before any intentional reconciliation. This compares operator-supplied evidence only; it does not identify the destination or prove byte-for-byte DB equality. Follow with synthetic behavioral SQL and real Auth/RLS/CRUD/duplicate-import tests on the isolated recovery project; ensure no email is sent. Recheck trigger and constraint behavior after the provider's replica-mode import, which temporarily disables triggers.
4. **Never reconnect a restored old snapshot blindly.** A backup can predate account deletions, consent withdrawals, subscription edits, session revocations and delivery acceptance. Keep writes and email frozen until these are reconciled against independently retained, authorized incident evidence. Treat all restored pending, sending, failed and uncertain reminders as review-required; do not mass-reset jobs or replay queues/DLQ. A recovery may not re-enable reminders until deduplication is reconciled, current consent is revalidated, deleted accounts are removed or kept inaccessible, and old Auth sessions/tokens are invalidated. If reconciliation is impossible, remain offline and seek qualified review.
5. Recreate and validate Auth/Turnstile, redirect allowlist, SMTP/sender configuration, Worker, queue/DLQ, Cron and monitoring separately with fresh appropriately scoped secrets. Record backup date, actual RPO, restore elapsed time/RTO, inventory and behavioral test results, reconciliation outcomes, and responsible operator. Reopen only through the reviewed production launch/incident gate.

Repeat the isolated drill after significant schema changes and at least quarterly. Seven daily recovery points is the initial retention proposal, subject to privacy review and secure erasure obligations. Never keep backups indefinitely by default. A fresh recovery project has not yet been provisioned, actual provider export/restore and timed RTO/RPO remain launch blockers.
