# PowerAutoDocs — Copilot instructions

This repository contains PowerAutoDocs, an npm package and Azure DevOps pipeline tool for generating structured documentation from unpacked Power Platform solutions.

Before changing code, read [AGENTS.md](../AGENTS.md) for the project’s session workflow and read the relevant design guide under [`project-guides/`](../project-guides/). These guides are shared engineering documentation; keep them current when architecture, constraints, or development process changes.

Key constraints:

- Never commit client data, credentials, live configs, generated output, unpacked solutions, Dataverse captures, logs, or caches. Preserve the existing `.gitignore` protections; test fixtures must be synthetic.
- Preserve the IR contract: parsers produce IR and renderers consume it. Make public IR changes additive unless compatibility has been explicitly reviewed.
- Renderers return semantic `DocNode[]`; serializers own Markdown, Word, and PDF formatting. Mermaid output must remain compatible with Mermaid 8.14 used by ADO Wiki.
- Keep configuration changes backward compatible and mirror schema changes in `samples/doc-gen.config.sample.yml`.
- Use the existing package scripts, tests, and dependencies. Do not add an npm dependency or change the package version without following the approval/release process documented in `project-guides/process.md`.
- Validate changes with the narrowest relevant tests, typecheck, and build; consult the verification guidance before claiming broader coverage.

Copilot skills for documenting Dataverse plug-ins/Custom APIs and client-side customizations live under `.github/skills/`; the coordinating agent is under `.github/agents/`.
