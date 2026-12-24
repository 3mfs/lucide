export function toPascalCase(kebab: string): string {
  return kebab
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

export function toCamelCase(kebab: string): string {
  const pascal = toPascalCase(kebab);
  if (!pascal) return pascal;
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export function toSnakeCase(kebab: string): string {
  return kebab
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

const SWIFT_KEYWORDS = new Set([
  'associatedtype',
  'class',
  'deinit',
  'enum',
  'extension',
  'fileprivate',
  'func',
  'import',
  'init',
  'inout',
  'internal',
  'let',
  'open',
  'operator',
  'private',
  'precedencegroup',
  'protocol',
  'public',
  'rethrows',
  'static',
  'struct',
  'subscript',
  'typealias',
  'var',
  'break',
  'case',
  'catch',
  'continue',
  'default',
  'defer',
  'do',
  'else',
  'fallthrough',
  'for',
  'guard',
  'if',
  'in',
  'repeat',
  'return',
  'switch',
  'throw',
  'where',
  'while',
  'as',
  'any',
  'Any',
  'false',
  'is',
  'nil',
  'self',
  'Self',
  'super',
  'throws',
  'true',
  'try',
  'package',
  'type',
  'Type',
  'Protocol',
]);

export function swiftPropertyName(kebab: string): string {
  const camel = toCamelCase(kebab);
  if (/^[0-9]/.test(camel)) {
    return `icon${toPascalCase(kebab)}`;
  }
  return SWIFT_KEYWORDS.has(camel) ? `\`${camel}\`` : camel;
}

export function swiftEnumCaseName(kebab: string): string {
  return swiftPropertyName(kebab);
}

export function rustVariantName(kebab: string): string {
  const pascal = toPascalCase(kebab);
  if (/^[0-9]/.test(pascal)) {
    return `Icon${pascal}`;
  }
  if (pascal === 'Self') {
    return 'SelfIcon';
  }
  return pascal;
}

export function kotlinPropertyName(kebab: string): string {
  const pascal = toPascalCase(kebab);
  if (/^[0-9]/.test(pascal)) {
    return `Icon${pascal}`;
  }
  return pascal;
}

export function jsComponentName(kebab: string): string {
  const pascal = toPascalCase(kebab);
  if (/^[0-9]/.test(pascal)) {
    return `Icon${pascal}`;
  }
  return pascal;
}
