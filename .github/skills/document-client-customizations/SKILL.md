---
name: document-client-customizations
description: Create source-grounded documentation for React/TypeScript PCF controls and client-side form, ribbon, or command customizations. Use when asked to trace customization code and deployment/configuration mappings from supplied folders.
---

# Document Client-Side Customizations

Produce documentation only. Treat all provided roots as read-only and write only beneath the output root explicitly supplied by the user. Never connect to Dataverse, build, test, deploy, import, or modify the customization code or configuration.

## Required runtime inputs

Obtain these paths if they were not supplied:

1. Customization source root(s): React/TypeScript/PCF controls, form scripts, command implementations, shared helpers, and related project files.
2. Optional documentation/build/deployment-mapping root(s): READMEs, build configuration, import/export scripts, manifests, or mapping documents. These may be inside the source roots.
3. Output root: destination for generated Markdown.

Never hardcode or reuse machine-specific paths. Ask when roots are missing or ambiguous. Keep inputs read-only, ensure the output root is separate from source roots, and do not overwrite source or unrelated documents.

## Workflow

1. Inventory supplied roots. Identify PCF controls, React/TypeScript modules, form libraries, command implementations, shared helpers, localization resources, manifests, build configuration, READMEs, and import/deployment scripts. Distinguish generated files from maintained source using repository metadata and file headers where available.
2. Trace each customization from its entry point or registration/configuration mapping into implementation and shared helpers. Follow data access, Dataverse client abstractions, event wiring, validation, localization, feature flags, and error handling where evidenced.
3. Inspect READMEs, project/build config, manifests, and deployment/import scripts for build outputs, assembly/resource names, mappings, and environment-dependent assumptions. Treat these files as evidence of intended mechanics, not proof that a deployment actually occurred or that a live binding is correct.
4. Group pages by evidenced solution area, capability, control, or form/command surface. Label inferred groupings as such.
5. Cite claims using repository-relative file paths and line numbers or symbols. Avoid absolute machine paths and do not emit tokens, credentials, tenant/environment identifiers, or unrelated client data.
6. Record unknown, unverified, missing, or conflicting bindings/mappings explicitly. Do not imply deployment state or runtime behavior without direct evidence.

## Deliverables

Write under the supplied output root:

- `index.md`: documentation scope, relative navigation, grouping method, and coverage summary.
- One Markdown page per control or coherent customization group, covering purpose, entry point, user interaction, implementation flow, data sources/operations, localization, dependencies, configuration/build/deployment mapping, and limitations as supported by evidence.
- `unverified-and-unmapped.md`: missing source links, uncertain form/command bindings, generated artifacts that cannot be traced, conflicting mappings, and deployment/runtime claims that cannot be verified from supplied files.

Use relative links between pages and concise citations near claims. Separate verified code behavior from intended configuration and inference. Where a detail is missing, state “Not found in supplied sources” rather than filling it in from assumptions.

## Safety and quality checks

- Never access Dataverse or other live environments.
- Never run builds, tests, package installs, deployment/import scripts, or commands that mutate the supplied roots.
- Do not edit source, project/build files, manifests, or registration data.
- Do not include secrets, raw client exports, or absolute local paths in generated documentation.
- Ensure every generated file is beneath the caller-provided output root; verify relative links and evidence references before completion.

## Example invocation

> Document the PCF controls and client form/command customizations from `<source-root>` (deployment mappings are in `<mapping-root>`). Write the Markdown pages to `<output-root>`.
