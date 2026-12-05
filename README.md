# PowerAutoDocs

Automated as-built documentation generator for Power Platform solutions.

Reads unpacked solution XML directly from Git and publishes structured, cross-linked documentation to an Azure DevOps Wiki and/or a Word document — run locally or via an Azure DevOps pipeline. (A PDF export is also available today but is being phased out — see [Output formats](#output-formats).)

[![npm](https://img.shields.io/npm/v/powerautodocs)](https://www.npmjs.com/package/powerautodocs)
[![license](https://img.shields.io/npm/l/powerautodocs)](LICENSE)
[![node](https://img.shields.io/node/v/powerautodocs)](https://nodejs.org)

**[View architecture →](https://lewginn.github.io/PowerAutoDocs/)** · **[Documentation wiki →](https://github.com/lewginn/PowerAutoDocs/wiki)**

---

## What it documents

Covers the full stack of a Dataverse / Power Platform solution:

| Component | Output |
| --- | --- |
| Tables & Columns | Schema, types, required flags, custom vs standard |
| Views | Filter conditions, linked entity joins, column lists |
| Forms | Tab/section/field breakdown, compact or detailed layout |
| Relationships | 1:N with direction, custom vs OOB, ER diagram |
| Power Automate Flows | Trigger, nested action tree with branch markers, Mermaid flowchart |
| Classic Workflows | XAML-based workflows with condition steps |
| Business Rules | If/else branches, show/hide/required/clear actions |
| Plugins | Assembly metadata, step registrations, entity/message/stage |
| Web Resources (JS) | Function index, JSDoc, namespace detection, AI-generated per-function summaries |
| Security Roles | Privilege matrix per entity (Create/Read/Write/Delete/Append/AppendTo) |
| Environment Variables | Type, default value, secret store |
| Connection References | Connector name, logical name |
| Global Choices | Option sets with values and labels |
| Email Templates | Subject, plain text body with field placeholders |
| Model-Driven Apps | Entity list, app settings, role mappings |
| Power Pages | Site map, page tree, web templates, content snippets, forms, lists, web roles and access rules (opt-in — off by default) |

## Output formats

Configurable independently:

| Format | Description |
| --- | --- |
| **ADO Wiki** | Structured, cross-linked pages published to Azure DevOps Wiki via REST API. Includes Mermaid ER diagrams and per-flow flowcharts. |
| **Word (.docx)** | Single self-contained document mirroring the wiki structure. A4, proportional column tables, auto-populated TOC, Mermaid diagrams embedded as images. Renders into your own company template when you supply one — see [Company Word template](#company-word-template). |
| **PDF** *(deprecated — planned removal)* | Same structure as Word but generated via pdfmake, which lags Word on theming and formatting fidelity and omits Mermaid diagrams. Local output only — not published to ADO Wiki. If you need a PDF, use Word's own **Export to PDF** on the `.docx` output instead. |

Mermaid diagrams are embedded as images in both the ADO Wiki and Word output. PDF output (deprecated) omits them.

### Company Word template

Point `output.wordTemplate` at your organisation's Word template and the documentation is
rendered *into* it, rather than into a lookalike of it:

```yaml
output:
  word: true
  wordTemplate: ./company-template.dotx    # .docx or .dotx
  wordTemplateStyles:
    table: 'Company Table'                 # a table style defined in the template
    bullet: 'Company Bullet'               # a list paragraph style defined in the template
```

The template keeps every visual decision it already makes — fonts, heading styles, page size,
margins, and the headers and footers carrying the logo. `wordTheme` is bypassed for everything
the template defines.

No preparation needed: an ordinary company template works as-is, its sample body replaced by
the generated documentation. Add the text `{{content}}` to the template to control placement
instead, in which case everything around it — a cover page before, a back page after — is
preserved exactly.

`wordTemplate` is resolved relative to the folder holding `doc-gen.config.yml`, unlike
`solutions[].path`, which resolves against the working directory.

### Wiki structure

```
📁 [Solution Name]
├── 🏠 Overview               ← component counts + solutions table
├── 📁 Data Model
│   ├── 📊 ER Diagram         ← auto-generated Mermaid erDiagram
│   └── 📋 [Table] × N
│       ├── Columns
│       ├── Views
│       ├── Forms
│       ├── Relationships
│       └── Business Rules
├── 📁 Automation
│   ├── 🔄 Flows              ← summary + per-flow pages with Mermaid diagrams
│   ├── ⚡ Classic Workflows
│   └── 🔌 Plugin Assemblies
├── 📁 Custom Code
│   └── 📜 Web Resources (JS)
├── 📁 Security
│   └── 🔐 Security Roles
├── 📁 Integrations
│   ├── 🌍 Environment Variables
│   └── 🔗 Connection References
├── 🎛️ Global Choices
├── 📧 Email Templates
├── 📱 Model-Driven Apps
└── 🌐 Power Pages
```

## AI Enrichment (optional)

Generates short, plain-English summaries for the harder-to-skim parts of a solution — Power Automate Flows, Classic Workflows, Business Rules, Plugin Assemblies, and JS Web Resources — injected as a **Summary** section on each component's page. JS Web Resources also get a per-function one-liner replacing the almost always empty JSDoc "Description" column.

Off by default. Base documentation is fully deterministic whether or not it is enabled.

- **Cache-first** — summaries are hashed and stored in a committed cache file. Unchanged components reuse their cached summary with no API call and no cost.
- **Pluggable provider** — Anthropic (Claude) or Azure OpenAI, including managed identity.
- **Opt-in per component type** — enable only the components you want summarised.

## How it works

```
Unpacked Solution XML / JSON
        ↓
    Parsers (one per component type)
        ↓
    IR (typed TypeScript interfaces)
        ↓
    Enrichment (ERD, Mermaid diagrams, optional AI summaries)
        ↓
    Renderers (emit format-agnostic DocNode[])
        ↓
    MarkdownSerializer → ADO Wiki Publisher (REST API)
    DocxSerializer     → Word .docx file
    PdfSerializer      → PDF file (deprecated — planned removal)
```

Parsers only produce IR. Renderers only consume IR. Neither knows about the other — swap or add output formats without touching parsing logic.

---

## Quick start

```bash
# 1. Unpack your solution
pac solution unpack --zipfile MySolution.zip --folder ./unpacked/MySolution

# 2. Add a doc-gen.config.yml to your repo root (copy from samples/)

# 3. Run
npx powerautodocs@latest
```

PowerAutoDocs can be run locally or triggered automatically via an Azure DevOps pipeline. For full setup instructions see the **[documentation wiki](https://github.com/lewginn/PowerAutoDocs/wiki)**:

- [Running Locally](https://github.com/lewginn/PowerAutoDocs/wiki/Running-Locally)
- [Running via ADO Pipeline](https://github.com/lewginn/PowerAutoDocs/wiki/Running-via-ADO-Pipeline)
- [Configuration](https://github.com/lewginn/PowerAutoDocs/wiki/doc-gen.config.yml)

---

## Multiple publisher prefixes in XML input

**Implemented on this branch; npm publication is pending.** An unpacked solution containing
components from multiple publishers needs only one `solutions` entry:

```yaml
solutions:
  - path: ./unpacked/MixedSolution
    publisherPrefixes: [sol1, sol2]
parse:
  excludeStandardRelationships: true
```

Use prefix values **without** a trailing underscore. `publisherPrefixes` takes precedence
when supplied; it is not combined with the legacy `publisherPrefix`, which remains supported.
The list must be nonempty and contain only nonblank strings without trailing underscores.
A scalar string, null, non-string entries, empty lists and blank entries fail config loading.
Entries are trimmed, lowercased and deduplicated case-insensitively.

Relationship custom detection, security-role privilege filtering, global-choice selection
and model-driven app custom-table classification match **any** selected prefix with an `_`
boundary (`sol1_` or `sol2_`, not `sol10_`). All three output assemblers use the explicit
plural list for ERD selection, falling back to the actual manifest publisher prefix when
no list is supplied. Mixed-prefix relationships therefore remain available to the ERD with
`excludeStandardRelationships: true`; the manifest's publisher metadata is not rewritten.

This is **not** a general component filter: table/column custom detection still uses the
existing XML metadata/name rules, and flows, plugins and other component selection are
unchanged. Existing no-prefix fallbacks remain; snapshot input is unaffected. Do not repeat
the same directory for each prefix.

## Live Dataverse capture and offline documentation

The package also includes **`powerautodocs-index`**, a read-only TypeScript port of
SolutionIndexExporter. Capture component membership and effective metadata directly from
Dataverse, then generate documentation from the saved snapshot without a live connection.
The existing PAC-unpacked XML workflow is unchanged.

### Capture

Acquire a Dataverse bearer token outside this package and inject it as
`DATAVERSE_ACCESS_TOKEN`. The token must target the environment URL; its user/application
must have permission to read solution components, metadata and the selected component tables.
No login prompt, client secret, token acquisition or solution mutation is performed by the
exporter. Never pass the token on the command line or commit it to configuration.

```powershell
# Replace <pinned-version> with a published version that includes the exporter.
npx --package="powerautodocs@<pinned-version>" powerautodocs-index --url https://org.crm.dynamics.com --solutions SolA SolB --out .\solution-components.json --resolved-out .\resolved-definitions

# Local development, before publication:
npx tsx src\dataverse\indexCli.ts --url https://org.crm.dynamics.com --solutions SolA SolB
```

`--out` defaults to `solution-components.json`; `--resolved-out` defaults to
`resolved-definitions`. Use `--index-only` to skip resolved definitions, `--token-env NAME`
to select another token environment variable, or `--help` for usage. All requested solutions
must exist. Retrieval errors fail the capture unless `--allow-partial` is explicitly selected;
partial snapshots carry diagnostics and a completeness flag.

The legacy component index remains consumable by the C# SolutionBuilderFromIndex tool.
Resolved snapshots contain a versioned manifest, the index, `entities/<logicalName>.json`,
`components/<componentType>/<objectId>.json` (numeric component-type folders) and a
`schema-summary.md`. Attribute/relationship GUID lookup uses cached environment-wide
`RetrieveAllEntities` metadata to preserve unpublished semantics; this can be a large payload.
They capture a **deduplicated union of effective environment definitions**,
including managed components and unpublished metadata (`RetrieveAsIfPublished`), not each
solution's historical layers or a deployable solution export. The service is not frozen during
capture; avoid modifying/publishing customizations while it runs.

Tables selected with include-all behavior expand their columns, relationships, forms, views
and charts. Indexing excludes `createdby`, `modifiedby`, `statecode`, `statuscode`, `ownerid`,
`owningbusinessunit`, `owninguser`, `owningteam` and Owner-type attributes. Documentation
filters do not alter the exported index.

### Document the snapshot

Use this input **instead of** a `solutions` list in `doc-gen.config.yml`:

```yaml
snapshot:
  path: ./resolved-definitions  # Relative to the folder containing this config
  allowPartial: false          # Reject incomplete captures by default
output:
  path: ./output
  word: true
  wiki: false
  wordDiagrams: false
aiEnrichment:
  enabled: false
```

Then run `powerautodocs` normally. Snapshot input supports detailed tables, columns,
relationships, forms, views and connection references. Roles, workflows/flows, charts,
web resources, sitemaps, apps, plugins, canvas apps and unmapped types remain an **inventory**:
a captured record is not a full privilege matrix, workflow analysis or registration graph.
The Dataverse Snapshot section identifies provenance, failed/unmapped resolutions and
incomplete captures. Existing component toggles and documentation column filters still apply.
The exporter retains the original C# connection-reference mapping (`10142`); its live
compatibility needs environment verification because the public component-choice reference
does not establish that number as stable. Connector types `371`/`372` are not remapped.
The offline adapter recognizes resolved `componentTypeName: connectionreference` records
while preserving their actual indexed numeric type and GUID.

Snapshot paths/artifacts are validated before use. Keep the whole snapshot together;
the standalone legacy index is not a documentation input. AI processing is off by default
and is not required for this workflow.

**Client-data safety:** captures contain real definitions and potentially sensitive content.
Never commit snapshots, indexes, generated summaries, tokens or raw API responses in this
repository. The default capture paths are ignored; add ignore rules for custom output paths
before the first run. Store pipeline artifacts only in access-controlled storage. Live C#/Web
API parity requires a designated test environment and is not established by synthetic tests.

## Requirements

- Node.js 22+ (Node 24 LTS recommended — it is what CI and the sample pipeline use)
- Power Platform CLI (`pac`) for unpacked input, or a Dataverse bearer token for live capture
- Azure DevOps Wiki for wiki output (optional if using Word output only)

## License

MIT — see [LICENSE](LICENSE)
