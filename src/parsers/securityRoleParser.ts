import * as fs from 'fs';
import * as path from 'path';
import { XMLParser } from 'fast-xml-parser';
import type {
    SecurityRoleModel,
    EntityPrivileges,
    PrivilegeLevel,
} from '../ir/securityRole.js';

import { publisherPrefixes, matchesPublisherPrefix, type PublisherPrefixInput } from '../config/publisherPrefixes.js';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

// Maps XML level strings to our PrivilegeLevel type
function parseLevel(level: string | undefined): PrivilegeLevel {
    switch (level) {
        case 'Global': return 'Global';
        case 'Deep': return 'Deep';
        case 'Local': return 'Local';
        case 'Basic': return 'Basic';
        default: return 'None';
    }
}

// Extracts operation and entity logical name from privilege name string.
// e.g. "prvCreatemyprefix_Application" → { op: "create", entityLogical: "myprefix_Application" }
// e.g. "prvAppendTomyprefix_Application" → { op: "appendTo", entityLogical: "myprefix_Application" }
const PRIV_REGEX =
    /^prv(Create|Read|Write|Delete|AppendTo|Append|Assign|Share)(.+)$/i;

interface ParsedPrivilege {
    op: keyof Omit<EntityPrivileges, 'entityName' | 'entityLogicalName'>;
    entityLogical: string;
    originalEntityPart: string;
    level: PrivilegeLevel;
}

function parsePrivilegeName(
    name: string,
    level: string | undefined,
    publisherPrefix?: PublisherPrefixInput
): ParsedPrivilege | null {
    const match = name.match(PRIV_REGEX);
    if (!match) return null;

    const opRaw = match[1].toLowerCase() as string;
    const entityPart = match[2];

    // If a publisher prefix is provided, only accept entities with that prefix.
    // e.g. publisherPrefix="AppName" filters to "myprefix_*" entities only.
    const prefixes = publisherPrefixes(publisherPrefix);
    if (prefixes.length > 0) {
        if (!matchesPublisherPrefix(entityPart, prefixes)) return null;
    } else {
        // Without a prefix, at minimum require an underscore (i.e. exclude standard OOB entities).
        if (!entityPart.includes('_')) return null;
    }

    // Normalise entity logical name to lowercase
    const entityLogical = entityPart.toLowerCase();

    const op = opRaw === 'appendto'
        ? 'appendTo'
        : (opRaw as keyof Omit<EntityPrivileges, 'entityName' | 'entityLogicalName'>);

    return { op, entityLogical, originalEntityPart: entityPart, level: parseLevel(level) };
}

// Derives a display name from the original (pre-lowercase) entity part.
// Strips the publisher prefix: "myprefix_LeaveType" → "LeaveType"
function deriveDisplayName(originalEntityPart: string): string {
    const withoutPrefix = originalEntityPart.replace(/^[a-zA-Z0-9]+_/, '');
    return withoutPrefix.charAt(0).toUpperCase() + withoutPrefix.slice(1);
}

function emptyPrivileges(
    entityLogical: string,
    originalEntityPart: string
): EntityPrivileges {
    return {
        entityName: deriveDisplayName(originalEntityPart),
        entityLogicalName: entityLogical,
        create: 'None',
        read: 'None',
        write: 'None',
        delete: 'None',
        append: 'None',
        appendTo: 'None',
        assign: 'None',
        share: 'None',
    };
}

/**
 * Parses one Roles/*.xml file. Returns null if the file is unreadable, is not
 * XML, or has no <Role> root.
 *
 * Null rather than throwing, and per-file rather than per-folder: this used to
 * have no guard at all, so a single malformed role file threw a TypeError out of
 * the whole sweep. index.ts wraps component parsers in tryParse, so the blast
 * radius was every security role in the solution disappearing from the docs over
 * one bad file — while every sibling parser here skips the bad file and keeps the
 * rest. This matches them.
 */
export function parseSecurityRole(filePath: string, publisherPrefix?: PublisherPrefixInput): SecurityRoleModel | null {
    let role: any;
    try {
        const xml = fs.readFileSync(filePath, 'utf-8');
        const doc = parser.parse(xml);
        role = doc?.['Role'];
    } catch {
        return null;
    }
    // fast-xml-parser is not validating: a truncated file parses "successfully"
    // into an object with no Role node, so this guard is what actually catches it.
    if (!role) return null;

    const id: string = role['@_id'] ?? '';
    const name: string = role['@_name'] ?? path.basename(filePath, '.xml');
    const isCustomizable = String(role['IsCustomizable']) === '1';
    const isAutoAssigned = String(role['IsAutoAssigned']) === '1';

    const rawPrivileges = role['RolePrivileges']?.['RolePrivilege'];
    const privArray = Array.isArray(rawPrivileges) ? rawPrivileges : rawPrivileges ? [rawPrivileges] : [];
    return parseSecurityRoleContent({
        id, name, isCustomizable, isAutoAssigned,
        privileges: privArray.map(priv => ({ name: priv['@_name'] ?? '', level: priv['@_level'] ?? '' })),
    }, publisherPrefix);
}

export interface SecurityRoleContent {
    id: string;
    name: string;
    isCustomizable: boolean;
    isAutoAssigned: boolean;
    privileges: { name: string; level: string; entityLogicalName?: string; entityName?: string; operation?: ParsedPrivilege['op'] }[];
}

/** Explicit entity bindings bypass the XML-only custom-prefix heuristic. */
export function parseSecurityRoleContent(content: SecurityRoleContent, publisherPrefix?: PublisherPrefixInput): SecurityRoleModel {
    const entityMap = new Map<string, EntityPrivileges>();
    for (const privilege of content.privileges) {
        const match = privilege.name.match(PRIV_REGEX);
        const parsed = privilege.entityLogicalName && (privilege.operation || match)
            ? { op: privilege.operation ?? (match![1].toLowerCase() === 'appendto' ? 'appendTo' : match![1].toLowerCase()) as ParsedPrivilege['op'],
                entityLogical: privilege.entityLogicalName.toLowerCase(), originalEntityPart: privilege.entityName ?? privilege.entityLogicalName,
                level: parseLevel(privilege.level) }
            : parsePrivilegeName(privilege.name, privilege.level, publisherPrefix);
        if (!parsed) continue;
        if (!entityMap.has(parsed.entityLogical)) {
            const entry = emptyPrivileges(parsed.entityLogical, parsed.originalEntityPart);
            if (privilege.entityName) entry.entityName = privilege.entityName;
            entityMap.set(parsed.entityLogical, entry);
        }
        entityMap.get(parsed.entityLogical)![parsed.op] = parsed.level;
    }
    return { id: content.id, name: content.name, isCustomizable: content.isCustomizable,
        isAutoAssigned: content.isAutoAssigned,
        privileges: [...entityMap.values()].sort((a, b) => a.entityName.localeCompare(b.entityName)) };
}

/**
 * Scans a solution's Roles/ folder and returns a model per role file.
 * Pass publisherPrefix (e.g. "AppName") to filter privileges to that solution's
 * custom entities only. Without it, all entities with underscores are included.
 */
export function parseSecurityRoles(solutionRoot: string, publisherPrefix?: PublisherPrefixInput): SecurityRoleModel[] {
    const rolesDir = path.join(solutionRoot, 'Roles');
    if (!fs.existsSync(rolesDir)) return [];

    return fs
        .readdirSync(rolesDir)
        .filter(f => f.endsWith('.xml'))
        .map(f => parseSecurityRole(path.join(rolesDir, f), publisherPrefix))
        .filter((r): r is SecurityRoleModel => r !== null)
        .sort((a, b) => a.name.localeCompare(b.name));
}
