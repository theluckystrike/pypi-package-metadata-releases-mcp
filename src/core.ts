// Core business logic for PyPI JSON API and pypistats.org lookups.
import type { FetchText } from './types.js';

export const REPO = 'pypi-package-metadata-releases-mcp';
export const PYPI_BASE = 'https://pypi.org/pypi';
export const PYPISTATS_BASE = 'https://pypistats.org/api/packages';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=worker.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface PypiFileRaw {
  filename?: string;
  packagetype?: string;
  python_version?: string;
  requires_python?: string | null;
  size?: number;
  upload_time_iso_8601?: string;
  upload_time?: string;
  yanked?: boolean;
  yanked_reason?: string | null;
  digests?: { sha256?: string };
}

interface PypiInfoRaw {
  name?: string;
  version?: string;
  summary?: string | null;
  author?: string | null;
  author_email?: string | null;
  maintainer?: string | null;
  license?: string | null;
  license_expression?: string | null;
  home_page?: string | null;
  package_url?: string | null;
  project_url?: string | null;
  project_urls?: Record<string, string> | null;
  requires_python?: string | null;
  requires_dist?: string[] | null;
  classifiers?: string[] | null;
  keywords?: string | null;
  yanked?: boolean;
  yanked_reason?: string | null;
}

interface PypiResponseRaw {
  info?: PypiInfoRaw;
  releases?: Record<string, PypiFileRaw[]>;
}

interface PypiStatsRecentRaw {
  package?: string;
  type?: string;
  data?: {
    last_day?: number;
    last_week?: number;
    last_month?: number;
  };
}

export function normalizePackageName(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/.test(cleaned)) {
    throw new InputError(`Invalid PyPI package name "${raw}". Use PEP 503 names like "requests", "fastapi", or "scikit-learn".`);
  }
  return cleaned;
}

async function fetchJson<T>(fetchText: FetchText, url: string, cacheTtl = 1800): Promise<T> {
  const raw = await fetchText(url, { cacheTtl });
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('upstream returned invalid JSON');
  }
}

export async function getPackageMetadata(fetchText: FetchText, args: { package_name: string }) {
  const pkg = normalizePackageName(args.package_name);
  const data = await fetchJson<PypiResponseRaw>(fetchText, `${PYPI_BASE}/${encodeURIComponent(pkg)}/json`, 1800);
  const info = data.info ?? {};
  const releaseCount = Object.keys(data.releases ?? {}).length;
  const license = info.license_expression || info.license || null;
  return {
    summary: `${info.name ?? pkg} ${info.version ?? ''} on PyPI (${releaseCount} releases, requires Python ${info.requires_python ?? 'unspecified'}).`,
    name: info.name ?? pkg,
    version: info.version ?? null,
    description_summary: info.summary ?? null,
    author: info.author || info.maintainer || null,
    author_email: info.author_email ?? null,
    license,
    requires_python: info.requires_python ?? null,
    yanked: Boolean(info.yanked),
    yanked_reason: info.yanked_reason ?? null,
    total_releases: releaseCount,
    package_url: info.package_url ?? `https://pypi.org/project/${pkg}/`,
    home_page: info.home_page || null,
    project_urls: info.project_urls ?? {},
    classifiers: (info.classifiers ?? []).slice(0, 25),
  };
}

export async function getReleaseHistory(
  fetchText: FetchText,
  args: { package_name: string; limit?: number; include_yanked?: boolean }
) {
  const pkg = normalizePackageName(args.package_name);
  const limit = Math.min(Math.max(args.limit ?? 15, 1), 100);
  const includeYanked = args.include_yanked ?? true;
  const data = await fetchJson<PypiResponseRaw>(fetchText, `${PYPI_BASE}/${encodeURIComponent(pkg)}/json`, 1800);
  const releasesObj = data.releases ?? {};

  const entries = Object.entries(releasesObj)
    .map(([ver, files]) => {
      const list = files ?? [];
      const timestamps = list
        .map((f) => f.upload_time_iso_8601 || f.upload_time || '')
        .filter(Boolean)
        .sort();
      const latestUpload = timestamps[timestamps.length - 1] ?? null;
      const allYanked = list.length > 0 && list.every((f) => Boolean(f.yanked));
      const hasWheel = list.some((f) => f.packagetype === 'bdist_wheel');
      const hasSdist = list.some((f) => f.packagetype === 'sdist');
      const requiresPython = list.find((f) => f.requires_python)?.requires_python ?? null;
      return {
        version: ver,
        uploaded_at: latestUpload,
        file_count: list.length,
        has_wheel: hasWheel,
        has_sdist: hasSdist,
        yanked: allYanked,
        requires_python: requiresPython,
      };
    })
    .filter((r) => (includeYanked ? true : !r.yanked))
    .sort((a, b) => (b.uploaded_at ?? '').localeCompare(a.uploaded_at ?? ''));

  const slice = entries.slice(0, limit);
  return {
    summary: `${data.info?.name ?? pkg} has ${entries.length} indexed releases (showing ${slice.length} most recent).`,
    package: data.info?.name ?? pkg,
    latest_version: data.info?.version ?? null,
    total_releases: entries.length,
    returned: slice.length,
    releases: slice,
  };
}

export async function getDownloadStats(fetchText: FetchText, args: { package_name: string }) {
  const pkg = normalizePackageName(args.package_name);
  const data = await fetchJson<PypiStatsRecentRaw>(
    fetchText,
    `${PYPISTATS_BASE}/${encodeURIComponent(pkg)}/recent`,
    3600
  );
  const stats = data.data ?? {};
  const lastDay = stats.last_day ?? 0;
  const lastWeek = stats.last_week ?? 0;
  const lastMonth = stats.last_month ?? 0;
  return {
    summary: `${data.package ?? pkg} PyPI downloads: ${lastDay.toLocaleString('en-US')} last day, ${lastWeek.toLocaleString('en-US')} last week, ${lastMonth.toLocaleString('en-US')} last month.`,
    package: data.package ?? pkg,
    last_day: lastDay,
    last_week: lastWeek,
    last_month: lastMonth,
    source: 'pypistats.org',
  };
}

function parseVersionTuple(v: string): [number, number] | null {
  const m = v.trim().match(/^(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2])];
}

function compareTuples(a: [number, number], b: [number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  return a[1] - b[1];
}

export function evaluatePythonSpecifier(spec: string, target: string): boolean | null {
  const tv = parseVersionTuple(target);
  if (!tv) return null;
  const clauses = spec
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length === 0) return null;
  for (const clause of clauses) {
    const m = clause.match(/^(>=|<=|!=|==|~=|>|<)\s*(\d+\.\d+)/);
    if (!m) return null;
    const op = m[1];
    const cv = parseVersionTuple(m[2]);
    if (!cv) return null;
    const cmp = compareTuples(tv, cv);
    if (op === '>=' && !(cmp >= 0)) return false;
    if (op === '<=' && !(cmp <= 0)) return false;
    if (op === '>' && !(cmp > 0)) return false;
    if (op === '<' && !(cmp < 0)) return false;
    if (op === '==' && !(cmp === 0)) return false;
    if (op === '!=' && !(cmp !== 0)) return false;
    if (op === '~=' && !(tv[0] === cv[0] && tv[1] >= cv[1])) return false;
  }
  return true;
}

export async function checkPythonRequires(
  fetchText: FetchText,
  args: { package_name: string; target_python?: string }
) {
  const pkg = normalizePackageName(args.package_name);
  const data = await fetchJson<PypiResponseRaw>(fetchText, `${PYPI_BASE}/${encodeURIComponent(pkg)}/json`, 1800);
  const info = data.info ?? {};
  const requiresPython = info.requires_python ?? null;
  const pythonClassifiers = (info.classifiers ?? [])
    .filter((c) => c.startsWith('Programming Language :: Python ::'))
    .map((c) => c.replace('Programming Language :: Python :: ', '').trim());

  let targetCompatible: boolean | null = null;
  if (args.target_python?.trim()) {
    if (!parseVersionTuple(args.target_python)) {
      throw new InputError(`Invalid target_python "${args.target_python}". Use major.minor format like "3.11" or "3.12".`);
    }
    targetCompatible = requiresPython ? evaluatePythonSpecifier(requiresPython, args.target_python) : null;
  }

  return {
    summary: `${info.name ?? pkg} ${info.version ?? ''} requires Python ${requiresPython ?? 'unspecified'}${
      args.target_python ? ` (target ${args.target_python}: ${targetCompatible === null ? 'unknown' : targetCompatible ? 'compatible' : 'incompatible'})` : ''
    }.`,
    package: info.name ?? pkg,
    version: info.version ?? null,
    requires_python: requiresPython,
    target_python: args.target_python ?? null,
    target_compatible: targetCompatible,
    declared_python_classifiers: pythonClassifiers,
  };
}

export async function getPackageDependencies(
  fetchText: FetchText,
  args: { package_name: string; version?: string; include_extras?: boolean }
) {
  const pkg = normalizePackageName(args.package_name);
  const ver = args.version?.trim();
  const url = ver
    ? `${PYPI_BASE}/${encodeURIComponent(pkg)}/${encodeURIComponent(ver)}/json`
    : `${PYPI_BASE}/${encodeURIComponent(pkg)}/json`;
  const data = await fetchJson<PypiResponseRaw>(fetchText, url, 1800);
  const info = data.info ?? {};
  const rawList = info.requires_dist ?? [];

  const core: Array<{ raw: string; package: string; specifier: string | null; marker: string | null }> = [];
  const extras: Record<string, Array<{ raw: string; package: string; specifier: string | null; marker: string }>> = {};

  for (const entry of rawList) {
    const [reqPart, markerPart] = entry.split(';').map((s) => s.trim());
    const nameMatch = reqPart.match(/^([A-Za-z0-9._-]+(?:\[[^\]]+\])?)\s*(.*)$/);
    const depPkg = nameMatch ? nameMatch[1] : reqPart;
    const spec = nameMatch && nameMatch[2] ? nameMatch[2].trim() : null;
    const extraMatch = markerPart?.match(/extra\s*==\s*["']([^"']+)["']/);
    if (extraMatch) {
      const extraName = extraMatch[1];
      if (!extras[extraName]) extras[extraName] = [];
      extras[extraName].push({ raw: entry, package: depPkg, specifier: spec, marker: markerPart });
    } else {
      core.push({ raw: entry, package: depPkg, specifier: spec, marker: markerPart || null });
    }
  }

  const includeExtras = args.include_extras ?? true;
  return {
    summary: `${info.name ?? pkg} ${info.version ?? ''} declares ${core.length} core dependencies and ${Object.keys(extras).length} optional extra groups.`,
    package: info.name ?? pkg,
    version: info.version ?? null,
    core_count: core.length,
    extra_groups: Object.keys(extras),
    core_dependencies: core,
    ...(includeExtras ? { optional_extras: extras } : {}),
  };
}
