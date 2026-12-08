---
name: document-dataverse-plugins
description: Create evidence-based documentation for C# Dataverse plug-ins and Custom APIs by tracing registration records to source implementations. Use when asked to document plug-in or Custom API behavior from provided source folders.
---

# Document Dataverse Plug-ins and Custom APIs

Produce documentation only. Treat all input folders as read-only and write only beneath the output root explicitly supplied by the user. Never connect to Dataverse, change registrations or source code, run builds, or deploy/import anything.

## Required runtime inputs

Before inspecting files, obtain these paths if not already provided:

1. Registration/documentation root: exported registration descriptions, registration XML/JSON, or other user-provided records that identify plug-ins and Custom APIs.
2. C# source root(s): implementation code and any relevant local helper projects.
3. Output root: where generated Markdown may be written.

Paths are run-specific; never assume, embed, or reuse a previous machine's paths. If a path is missing or ambiguous, ask rather than guessing. Confirm the output root is distinct from read-only source locations. Never overwrite source files or unrelated existing documents.

## Workflow

1. Inventory only the supplied roots. Identify registration artifacts, project/solution metadata, source files, shared helpers, and generated files. Do not dump large or client-specific file contents into logs or external services.
2. Extract registered plug-in types, steps, messages, entities, stages, modes, filtering attributes, images, configuration, execution order, and Custom API metadata when those fields are present. Preserve exact names from evidence.
3. Trace each registration/type to its C# implementation, then follow relevant execution paths into helper classes, services, data access, validation, and error handling. Read source; do not infer behavior from class names alone.
4. Group related registrations and APIs by evidenced business capability or module. If a grouping is inferred, label it as an inference and explain the evidence briefly.
5. Produce concise, navigable Markdown with source-relative evidence references (path and line or symbol). Do not include absolute local paths, credentials, tokens, tenant/environment identifiers, or unrelated client data.
6. Cross-check every registration against source and every documented implementation against registration evidence. Record gaps and uncertainty explicitly; do not claim completeness when matching is partial.

## Deliverables

Write under the user-provided output root:

- `index.md`: scope, inputs described by folder labels (not absolute paths), navigation, grouping method, and coverage summary.
- One Markdown page per capability/module, describing the associated registrations, implementation flow, inputs/outputs, side effects, dependencies, validations, and errors as supported by source evidence.
- `unmatched.md`: registrations without a located implementation, source implementations without a located registration, and any incomplete or ambiguous mapping.

Use relative links between generated pages. Include registration details only where present in input material. Mark absent details as “Not found in supplied registration/source material,” not as a platform default. Separate verified behavior from interpretation. Cite evidence near each substantive claim.

## Safety and quality checks

- Inputs are read-only; output writes stay inside the provided output root.
- Do not run `dotnet`, `msbuild`, tests, import scripts, deployment tools, or Dataverse/API calls.
- Do not create or reproduce secrets, live configuration, client identifiers, or raw registration dumps in deliverables.
- Do not edit registrations or implementation code.
- Check generated links, file names, and evidence references; remove claims without traceable evidence and list unresolved questions in `unmatched.md`.

## Example invocation

> Document the Dataverse plug-ins and Custom APIs. Registration docs are in `<registration-root>`, C# source is in `<source-root>`, and generated Markdown should go in `<output-root>`.
