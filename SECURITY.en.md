# Reporting a vulnerability

[中文](SECURITY.md) | English

Read this when you find a security vulnerability. Routine audits and dependency upgrades are covered in [Security and dependency audits](docs/SECURITY.md) (Chinese).

## How to report

**Do not report security vulnerabilities in a public issue.** Contact the maintainer by the email or private message listed on their GitHub profile, and include:

- what the problem is
- how to reproduce it
- which features or data it affects
- a suggested fix, if you have one

The maintainer will deal with it as soon as possible after confirming it.

## What not to include

- Do not submit `.env`, the AppID, the Client Secret, tokens or database passwords.
- Do not put real group numbers, QQ numbers or chat messages in issues, logs or test data.

## Secure defaults

- Message text is not stored by default. When you turn it on, only the message that triggered a punishment is kept, up to 200 characters. It appears only in private-message cards and the console, and is cleared when it expires.
- Secrets are read only from `.env`, environment variables or Docker secrets. No API or page shows them.
- The admin console is off by default and has sign-in and rate limiting. If you expose it, put it behind an HTTPS reverse proxy and consider restricting source IPs.

What personal data is stored, for how long, and how to delete it is described in [Data compliance](docs/DATA-COMPLIANCE.md) (Chinese).
