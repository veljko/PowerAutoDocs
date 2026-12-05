export type PublisherPrefixInput = string | string[];

export function publisherPrefixes(input?: PublisherPrefixInput): string[] {
  const values = Array.isArray(input) ? input : input ? [input] : [];
  return [...new Set(values.map(value => value.trim().toLowerCase()).filter(Boolean))];
}

export function matchesPublisherPrefix(logicalName: string, prefixes: readonly string[]): boolean {
  const name = logicalName.toLowerCase();
  return prefixes.some(prefix => name.startsWith(`${prefix}_`));
}
