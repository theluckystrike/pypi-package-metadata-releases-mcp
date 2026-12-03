// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  checkPythonRequires,
  getDownloadStats,
  getPackageDependencies,
  getPackageMetadata,
  getReleaseHistory,
  InputError,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'pypi-package-metadata-releases',
  metaDescription:
    'Live PyPI JSON API and pypistats.org MCP server for Python package metadata, release history, download metrics, Python version constraints, and dependency inspection.',
  intro:
    'Live Python package metadata, chronological release history, pypistats.org download counts, Python compatibility checks, and dependency parsing read directly from PyPI.',
};

export const TOOL_INFO = [
  {
    name: 'get_package_metadata',
    blurb: 'Fetch latest version, summary, author, license, classifiers, and project URLs for any PyPI package.',
  },
  {
    name: 'get_release_history',
    blurb: 'List chronological PyPI releases with upload timestamps, wheel and sdist availability, and yanked status.',
  },
  {
    name: 'get_download_stats',
    blurb: 'Retrieve recent daily, weekly, and monthly PyPI download totals from pypistats.org.',
  },
  {
    name: 'check_python_requires',
    blurb: 'Inspect requires_python constraints, Python classifiers, and test compatibility against a target Python version.',
  },
  {
    name: 'get_package_dependencies',
    blurb: 'Parse core runtime dependencies and optional extras from requires_dist for the latest or a pinned PyPI release.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream PyPI API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_package_metadata',
    {
      title: 'Get PyPI package metadata',
      description:
        'Look up a Python package on PyPI (pypi.org) to inspect its latest version, summary, author, license, requires_python constraint, total releases, project URLs, and classifiers.',
      inputSchema: {
        package_name: z.string().min(1).describe('PyPI package name (e.g. "requests", "fastapi", "pydantic").'),
      },
      annotations: { title: 'Get PyPI package metadata', ...RO },
    },
    wrap((a: any) => getPackageMetadata(fetchText, a))
  );

  server.registerTool(
    'get_release_history',
    {
      title: 'Get PyPI release history',
      description:
        'Retrieve chronological release versions for a PyPI package ordered newest first, including upload timestamps, file counts, wheel and sdist flags, yanked status, and requires_python.',
      inputSchema: {
        package_name: z.string().min(1).describe('PyPI package name (e.g. "django", "numpy", "requests").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum recent releases to return (1 to 100). Default 15.'),
        include_yanked: z.boolean().optional().describe('Include yanked releases in the list. Default true.'),
      },
      annotations: { title: 'Get PyPI release history', ...RO },
    },
    wrap((a: any) => getReleaseHistory(fetchText, a))
  );

  server.registerTool(
    'get_download_stats',
    {
      title: 'Get PyPI download statistics',
      description:
        'Fetch recent last-day, last-week, and last-month download counts for a Python package from pypistats.org.',
      inputSchema: {
        package_name: z.string().min(1).describe('PyPI package name (e.g. "requests", "urllib3", "boto3").'),
      },
      annotations: { title: 'Get PyPI download statistics', ...RO },
    },
    wrap((a: any) => getDownloadStats(fetchText, a))
  );

  server.registerTool(
    'check_python_requires',
    {
      title: 'Check Python version compatibility',
      description:
        'Inspect a PyPI package requires_python specifier and declared Python classifiers, and optionally test whether a target Python version (such as "3.11" or "3.12") satisfies the constraint.',
      inputSchema: {
        package_name: z.string().min(1).describe('PyPI package name (e.g. "requests", "fastapi").'),
        target_python: z.string().optional().describe('Optional target Python version to evaluate (e.g. "3.9", "3.11", "3.13").'),
      },
      annotations: { title: 'Check Python version compatibility', ...RO },
    },
    wrap((a: any) => checkPythonRequires(fetchText, a))
  );

  server.registerTool(
    'get_package_dependencies',
    {
      title: 'Get PyPI package dependencies',
      description:
        'Parse requires_dist metadata for the latest or a specific version of a PyPI package, separating core runtime dependencies from optional extra groups.',
      inputSchema: {
        package_name: z.string().min(1).describe('PyPI package name (e.g. "requests", "fastapi", "httpx").'),
        version: z.string().optional().describe('Optional exact release version (e.g. "2.32.3"). Defaults to latest.'),
        include_extras: z.boolean().optional().describe('Include optional extra dependency groups. Default true.'),
      },
      annotations: { title: 'Get PyPI package dependencies', ...RO },
    },
    wrap((a: any) => getPackageDependencies(fetchText, a))
  );

  return server;
}
