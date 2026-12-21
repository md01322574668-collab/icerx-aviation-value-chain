import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { makeResearchTools } from './research.mjs';

const CONTRACTS = Object.freeze({
  country_coverage: {
    inputSchema: z.strictObject({countries: z.array(z.string().regex(/^[A-Za-z]{2}$/)).min(1).max(8)}),
    openWorldHint: true,
  },
  coverage_methodology: {inputSchema: z.strictObject({}), openWorldHint: false},
  edition_availability: {inputSchema: z.strictObject({}), openWorldHint: false},
});

export function createMcpServer({dataBase = 'http://127.0.0.1:8000', fetchImpl, maxActive = 2} = {}) {
  if (!Number.isInteger(maxActive) || maxActive < 1 || maxActive > 4) {
    throw new TypeError('MCP concurrency must be an integer from one to four.');
  }
  const server = new McpServer({name:'icerx-aviation-research', version:'2.1.0'}, {
    instructions: 'Read-only civilian national inventory aggregates. Do not assume they measure traffic, ' +
      'flight activity, safety, or facility security. The service has no historical archive.',
  });
  let active = 0;
  // Validate the configured origin before starting the protocol. Client arguments
  // are never consulted when selecting an endpoint, credentials, or tools.
  const catalog = makeResearchTools({dataBase, fetchImpl});
  for (const entry of catalog) {
    const {inputSchema, openWorldHint} = CONTRACTS[entry.name];
    server.registerTool(entry.name, {
      title: entry.label,
      description: entry.description,
      inputSchema,
      annotations: {readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint},
    }, async (params, context) => {
      if (active >= maxActive) {
        return {isError:true, content:[{type:'text', text:'Research slots are busy; try again shortly.'}]};
      }
      active++;
      try {
        const evidence = [];
        const tool = makeResearchTools({dataBase, fetchImpl, signal:context.signal, evidence})
          .find((item) => item.name === entry.name);
        const result = await tool.execute('mcp', params, context.signal);
        const structuredContent = {result:result.details, evidence};
        return {
          ...(result.isError ? {isError:true} : {}),
          structuredContent,
          content:[{type:'text', text:JSON.stringify(structuredContent)}],
        };
      } catch {
        return {isError:true, content:[{type:'text', text:'The requested aggregate could not be verified.'}]};
      } finally {
        active--;
      }
    });
  }
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const server = createMcpServer({dataBase:process.env.AVIATION_DATA_BASE_URL});
    await server.connect(new StdioServerTransport());
  } catch {
    console.error('Failed to start the aviation research MCP server. Check the configured data origin.');
    process.exitCode = 1;
  }
}
