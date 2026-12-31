# Privacy and terms launch review

The static pages in `public/privacy.html` and `public/terms.html` are **non-effective drafts** for the private test environment. They have noindex metadata and do not constitute acceptance of final public terms. Keep the production release gate locked pending qualified review.

The text reflects the current code, not hypothetical integrations: manual and local CSV import, Supabase Auth and record storage, Cloudflare hosting/Access/Turnstile, and Brevo email only when enabled. It excludes bank connectivity, payment blocking, advertising, Gmail scanning and billing, which are not implemented.

## Decisions needed before public launch

- Confirm the legal operator name and address, verified privacy/support/grievance contact, effective date, launch countries and applicable law. Do not publish the founder's private email or other personal contact details without approval.
- Confirm the scope and commencement schedule of India's Digital Personal Data Protection Act, 2023 and Digital Personal Data Protection Rules, 2025 with qualified counsel. Review plain-language data/purpose notice, specific consent, withdrawal, correction/erasure, access and grievance procedures. The rules have staggered effective dates; do not claim blanket legal compliance.
- Confirm launch age policy. Proposed initial audience: adults 18+. This draft does not implement age verification.
- Confirm service provider agreements, actual processing regions, international transfers, data minimization and retention/deletion across active stores, backups and provider logs. Implement procedures for deletion reconciliation after a restore and incident notification.
- Verify final notice is accessible before sign-up, use a versioned acceptance mechanism where appropriate, and keep optional reminder consent separate. Do not collect consent to an unfinished policy or auto-opt users in.
- Confirm consumer-facing descriptions, pricing, refund/cancellation and support obligations before any paid plan. Confirm legal jurisdiction/dispute provisions with counsel rather than inventing a nonwaivable liability waiver.
- Confirm supported language(s), contact response process and rights-exercise workflow for the launch audience. Review changes before making either page effective.

Official references for legal review:
- [Digital Personal Data Protection Act, 2023](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf)
- [Digital Personal Data Protection Rules, 2025, Gazette notification (13 November 2025)](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf)

## Implemented self-service controls

Settings offers a fresh, authenticated JSON download of user-facing account details, subscription records and reminder preferences, plus the original CSV export. It excludes credentials, infrastructure logs, delivery internals and backup contents; this is not yet a complete formal privacy-request process. The reminder preference is separate and off by default. Saved status and withdrawal instructions are visible. Account deletion removes active application records, not a guarantee of immediate removal from provider logs or backups.
