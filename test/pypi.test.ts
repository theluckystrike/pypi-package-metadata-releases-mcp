import { describe, expect, it } from 'vitest';
import {
  checkPythonRequires,
  evaluatePythonSpecifier,
  getDownloadStats,
  getPackageDependencies,
  getPackageMetadata,
  getReleaseHistory,
  InputError,
  normalizePackageName,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import type { FetchText } from '../src/types.js';

const MOCK_PYPI = {
  info: {
    name: 'requests',
    version: '2.34.2',
    summary: 'Python HTTP for Humans.',
    author: 'Kenneth Reitz',
    license_expression: 'Apache-2.0',
    requires_python: '>=3.10',
    requires_dist: [
      'charset_normalizer<4,>=2',
      'idna<4,>=2.5',
      'urllib3<3,>=1.26',
      'PySocks!=1.5.7,>=1.5.6; extra == "socks"',
    ],
    classifiers: [
      'Programming Language :: Python :: 3.10',
      'Programming Language :: Python :: 3.11',
      'Programming Language :: Python :: 3.12',
    ],
    project_urls: { Source: 'https://github.com/psf/requests' },
    yanked: false,
  },
  releases: {
    '2.34.1': [
      {
        packagetype: 'bdist_wheel',
        upload_time_iso_8601: '2026-04-01T10:00:00Z',
        yanked: true,
        requires_python: '>=3.9',
      },
    ],
    '2.34.2': [
      {
        packagetype: 'bdist_wheel',
        upload_time_iso_8601: '2026-05-14T19:25:26Z',
        yanked: false,
        requires_python: '>=3.10',
      },
      {
        packagetype: 'sdist',
        upload_time_iso_8601: '2026-05-14T19:25:30Z',
        yanked: false,
        requires_python: '>=3.10',
      },
    ],
  },
};

const MOCK_STATS = {
  package: 'requests',
  type: 'recent_downloads',
  data: { last_day: 56777693, last_week: 328568139, last_month: 1489038863 },
};

const mockFetch: FetchText = async (url) => {
  if (url.includes('pypistats.org')) return JSON.stringify(MOCK_STATS);
  return JSON.stringify(MOCK_PYPI);
};

describe('pypi-package-metadata-releases-mcp', () => {
  it('normalizes valid package names and rejects invalid ones', () => {
    expect(normalizePackageName(' Requests ')).toBe('requests');
    expect(normalizePackageName('scikit-learn')).toBe('scikit-learn');
    expect(() => normalizePackageName('bad pkg!')).toThrow(InputError);
  });

  it('fetches package metadata', async () => {
    const res = await getPackageMetadata(mockFetch, { package_name: 'requests' });
    expect(res.version).toBe('2.34.2');
    expect(res.license).toBe('Apache-2.0');
    expect(res.total_releases).toBe(2);
  });

  it('sorts release history newest first and filters yanked releases', async () => {
    const all = await getReleaseHistory(mockFetch, { package_name: 'requests', limit: 10 });
    expect(all.releases[0].version).toBe('2.34.2');
    expect(all.releases[0].has_wheel).toBe(true);
    expect(all.releases[0].has_sdist).toBe(true);

    const noYanked = await getReleaseHistory(mockFetch, { package_name: 'requests', include_yanked: false });
    expect(noYanked.releases).toHaveLength(1);
  });

  it('fetches download stats from pypistats', async () => {
    const res = await getDownloadStats(mockFetch, { package_name: 'requests' });
    expect(res.last_week).toBe(328568139);
    expect(res.source).toBe('pypistats.org');
  });

  it('evaluates requires_python specifiers accurately', () => {
    expect(evaluatePythonSpecifier('>=3.10,<3.14', '3.12')).toBe(true);
    expect(evaluatePythonSpecifier('>=3.10,<3.14', '3.9')).toBe(false);
    expect(evaluatePythonSpecifier('>=3.10,<3.14', '3.14')).toBe(false);
  });

  it('checks Python compatibility for a target version', async () => {
    const okRes = await checkPythonRequires(mockFetch, { package_name: 'requests', target_python: '3.12' });
    expect(okRes.target_compatible).toBe(true);
    expect(okRes.declared_python_classifiers).toContain('3.12');

    const badRes = await checkPythonRequires(mockFetch, { package_name: 'requests', target_python: '3.8' });
    expect(badRes.target_compatible).toBe(false);

    await expect(checkPythonRequires(mockFetch, { package_name: 'requests', target_python: 'abc' })).rejects.toThrow(InputError);
  });

  it('parses core dependencies and optional extras', async () => {
    const res = await getPackageDependencies(mockFetch, { package_name: 'requests' });
    expect(res.core_count).toBe(3);
    expect(res.extra_groups).toEqual(['socks']);
  });

  it('supports pinned version lookup in get_package_dependencies', async () => {
    let seenUrl = '';
    await getPackageDependencies(
      async (u) => {
        seenUrl = u;
        return mockFetch(u);
      },
      { package_name: 'requests', version: '2.34.2', include_extras: false }
    );
    expect(seenUrl).toContain('/requests/2.34.2/json');
  });

  it('normalizes future MCP protocol versions', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'MCP-Protocol-Version': '2026-07-28' },
    });
    expect(normalizeProtocolVersion(req).headers.get('mcp-protocol-version')).toBe(LATEST_PROTOCOL_VERSION);
  });

  it('serves /health and rejects GET /mcp with 405', async () => {
    const h = await worker.fetch(new Request('https://example.com/health'));
    expect(h.status).toBe(200);
    const m = await worker.fetch(new Request('https://example.com/mcp'));
    expect(m.status).toBe(405);
  });

  it('handles MCP initialize and tools/list over Worker fetch', async () => {
    const listRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': '2026-07-28',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const json = (await listRes.json()) as { result: { tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }> } };
    expect(json.result.tools.map((t) => t.name)).toEqual([
      'get_package_metadata',
      'get_release_history',
      'get_download_stats',
      'check_python_requires',
      'get_package_dependencies',
    ]);
    for (const t of json.result.tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
  });
});
