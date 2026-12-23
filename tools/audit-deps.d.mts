type Severity = 'info' | 'low' | 'moderate' | 'high' | 'critical';

export interface Advisory {
    id: string;
    package: string;
    severity: Severity;
    title: string;
    url: string;
    versions: string[];
    dependents: string[];
}
export interface PackageLicence {
    name: string;
    version: string;
    licence: string | undefined;
}
interface Entry {
    package: string;
    reason: string;
    by: string;
    added: string;
    expires: string;
}
export interface Allowlist {
    advisories: (Entry & { id: string })[];
    licences: (Entry & { licence: string })[];
}
type Scoped = Advisory & { scope: 'production' | 'development' };
export interface Decision {
    ok: boolean;
    failing: Scoped[];
    licences: PackageLicence[];
    expired: (Entry & { id?: string; licence?: string })[];
    accepted: ((Scoped | PackageLicence) & { entry: Entry })[];
    listed: Scoped[];
    unused: (Entry & { id?: string; licence?: string })[];
}

export const SEVERITIES: readonly Severity[];
export const PERMISSIVE: ReadonlySet<string>;
export const MAX_ACCEPT_DAYS: number;
export function parseAudit(ndjson: string): Advisory[];
export function parsePackages(ndjson: string): PackageLicence[];
export function isPermissive(licence: string | undefined): boolean;
export function parseAllowlist(json: string, today: string): Allowlist;
export function yarnOutput(
    args: readonly string[],
    result: { status: number | null; stdout: string; stderr: string; error?: Error },
): string;
export function decide(input: {
    production: readonly Advisory[];
    all: readonly Advisory[];
    packages: readonly PackageLicence[];
    allowlist: Allowlist;
    today: string;
    severity: Severity;
    devSeverity: Severity;
}): Decision;
export function render(
    decision: Decision,
    opts: { severity: Severity; devSeverity: Severity },
): string;
export function renderJson(
    decision: Decision,
    opts: { severity: Severity; devSeverity: Severity },
): string;
export function parseArgs(
    argv: readonly string[],
): { severity: Severity; devSeverity: Severity; allowlistPath: string; json?: true } | string;
