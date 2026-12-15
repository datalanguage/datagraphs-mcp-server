import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import ApiError from "@datalanguage/datagraphs-client/lib/errors/ApiError.js";
import ConfigurationError from "@datalanguage/datagraphs-client/lib/errors/ConfigurationError.js";
import { registerTools } from "./tools.js";

const DOCUMENTS = [
  {
    id: "urn:proj:Article:solar-farms",
    score: 0.82,
    document: "Solar farms reduce emissions across the region.",
  },
  {
    id: "urn:proj:Person:jane-doe",
    score: 0.61,
    document: "Jane Doe leads the renewable energy programme.",
  },
];

const connect = async (dataGraphsClient) => {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerTools(server, () => dataGraphsClient);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { client, server };
};

describe("get_relevant_documents tool", () => {
  let search;
  let client;
  let server;

  beforeEach(async () => {
    search = vi.fn().mockResolvedValue(DOCUMENTS);
    ({ client, server } = await connect({ documents: { search } }));
  });

  afterEach(async () => {
    await client.close();
    await server.close();
  });

  const findTool = async () => {
    const { tools } = await client.listTools();
    return tools.find((t) => t.name === "get_relevant_documents");
  };

  it("is listed as a read-only tool that needs a query and optionally takes a limit and filter", async () => {
    const tool = await findTool();

    expect(tool.annotations).toEqual({ readOnlyHint: true });
    expect(tool.inputSchema.required).toEqual(["query"]);
    expect(Object.keys(tool.inputSchema.properties).sort()).toEqual([
      "filter",
      "limit",
      "query",
    ]);
    expect(tool.description).toContain("DATAGRAPHS_CLIENT_ID");
  });

  it("searches documents with the query, limit as context size, and filter, and returns the hits as JSON text", async () => {
    const result = await client.callTool({
      name: "get_relevant_documents",
      arguments: {
        query: "renewable energy initiatives",
        limit: 5,
        filter: "type:Article",
      },
    });

    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith({
      query: "renewable energy initiatives",
      contextSize: 5,
      filter: "type:Article",
    });
    expect(result.isError).toBeFalsy();
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe("text");
    expect(JSON.parse(result.content[0].text)).toEqual(DOCUMENTS);
  });

  it("leaves limit and filter unset when they are not given, so the API defaults apply", async () => {
    await client.callTool({
      name: "get_relevant_documents",
      arguments: { query: "data retention policy" },
    });

    expect(search).toHaveBeenCalledWith({
      query: "data retention policy",
      contextSize: undefined,
      filter: undefined,
    });
  });

  it("returns an empty hit list as an empty JSON array, not an error", async () => {
    search.mockResolvedValue([]);

    const result = await client.callTool({
      name: "get_relevant_documents",
      arguments: { query: "nothing matches this" },
    });

    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0].text)).toEqual([]);
  });

  it.each([
    ["an empty query", { query: "" }],
    ["a missing query", {}],
    ["a limit of 0", { query: "x", limit: 0 }],
    ["a limit above 100", { query: "x", limit: 101 }],
    ["a fractional limit", { query: "x", limit: 2.5 }],
  ])("rejects %s without calling the API", async (_label, args) => {
    const result = await client.callTool({
      name: "get_relevant_documents",
      arguments: args,
    });

    expect(result.isError).toBe(true);
    expect(search).not.toHaveBeenCalled();
  });

  it("reports an API rejection as a tool error carrying the status and the API's message", async () => {
    search.mockRejectedValue(
      new ApiError(401, "Unauthorized", {
        json: { message: "Missing Authorization Header" },
      })
    );

    const result = await client.callTool({
      name: "get_relevant_documents",
      arguments: { query: "anything" },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("API Error 401 Unauthorized");
    expect(result.content[0].text).toContain("Missing Authorization Header");
  });

  it("reports missing configuration with the variables document search needs", async () => {
    search.mockRejectedValue(new ConfigurationError("API Key is required"));

    const result = await client.callTool({
      name: "get_relevant_documents",
      arguments: { query: "anything" },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("API Key is required");
    expect(result.content[0].text).toContain(
      "document search also require DATAGRAPHS_CLIENT_ID and DATAGRAPHS_CLIENT_SECRET"
    );
  });
});
