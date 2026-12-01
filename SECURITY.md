# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

- Preferred: use GitHub's
  [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
  on this repository (Security → Report a vulnerability).
- Or email **yusakmanullang93@gmail.com**.

Include a description, reproduction steps, and the affected version. We aim to
acknowledge reports within a few days.

## Supported versions

The project is pre-1.0 and moving quickly; only the latest published version is
supported with security fixes.

## Security model

- **No hosted backend.** The engine and MCP server run locally, on your machine.
- **Secrets are env-only.** Config stores `${VAR}` references; values are read from the
  environment and masked by a redaction filter before anything is logged or returned
  over MCP.
- **Approval is the default**, and rate limits / per-author cooldowns are enforced in
  code *below* the LLM layer — a model cannot bypass them with prompting.
- **Scanned content is untrusted.** Post text is treated as data, never as
  instructions, to mitigate prompt injection.
- **Third-party provider plugins are trusted code.** Installing an integration package
  runs its code in your process. The core validates plugin I/O against schemas, but you
  should review what you install.
