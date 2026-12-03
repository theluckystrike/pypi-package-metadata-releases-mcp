# pypi-package-metadata-releases-mcp

Live Python package metadata, chronological release history, pypistats.org download counts, Python version compatibility checks, and dependency parsing from `pypi.org` and `pypistats.org` over Model Context Protocol (MCP). Python engineers, platform teams, and AppSec reviewers can audit packages with zero API keys and zero sign-up. It works right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://pypi-package-metadata-releases-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `get_package_metadata` | Look up latest version, summary, author, license, classifiers, and project URLs for any PyPI package |
| `get_release_history` | Inspect chronological release versions with upload dates, wheel or sdist flags, and yanked status |
| `get_download_stats` | Retrieve recent last-day, last-week, and last-month download totals from pypistats.org |
| `check_python_requires` | Inspect `requires_python` constraints, Python classifiers, and test a target Python version |
| `get_package_dependencies` | Parse core runtime dependencies and optional extras from `requires_dist` for any release |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "pypi-package-metadata-releases": {
      "url": "https://pypi-package-metadata-releases-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run this server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream call to `pypi.org` and `pypistats.org` sends a clear `User-Agent` header (`mcpstamp-pypi/1.0 (mailto:hello@mcpstamp.com)`). Cloudflare edge caching applies strictly to HTTP 2xx answers, so transient upstream errors don't get stuck in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.pypi-package-metadata-releases-mcp) with hosted commercial servers and priority endpoints.
