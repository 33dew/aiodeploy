import type { BrowseInput, DatabaseEngine, QueryResult } from "@aiodeploy/shared";
import {
  ConnectError,
  type ConnectionTarget,
  type DataExplorer,
  type ExplorerFactory,
  QueryError,
} from "../src/services/explorer/types.ts";

export type FakeExplorer = {
  factory: ExplorerFactory;
  connections: { engine: DatabaseEngine; target: ConnectionTarget }[];
  browses: BrowseInput[];
  queries: string[];
  closed: number;
  failConnect: string | null;
  failQuery: string | null;
};

export function createFakeExplorer(): FakeExplorer {
  const fake: FakeExplorer = {
    connections: [],
    browses: [],
    queries: [],
    closed: 0,
    failConnect: null,
    failQuery: null,
    factory: async (engine, target) => {
      if (fake.failConnect) {
        throw new ConnectError(fake.failConnect);
      }
      fake.connections.push({ engine, target });
      const explorer: DataExplorer = {
        async tables() {
          return [{ schema: "public", name: "orders", kind: "table", rows: 2 }];
        },
        async browse(input) {
          fake.browses.push(input);
          return {
            columns: [{ name: "id", type: "integer", primaryKey: true, nullable: false }],
            rows: [[1], [2]],
            total: 2,
            page: input.page,
            pageSize: input.pageSize,
          };
        },
        async query(text): Promise<QueryResult> {
          fake.queries.push(text);
          if (fake.failQuery) {
            throw new QueryError(fake.failQuery);
          }
          return {
            columns: [{ name: "?column?", type: "int4" }],
            rows: [[1]],
            rowCount: 1,
            command: "SELECT",
            truncated: false,
            durationMs: 1,
          };
        },
        async keys() {
          return { keys: [{ key: "session:1", type: "string", ttl: 60 }], cursor: "0" };
        },
        async value(key) {
          return {
            key,
            type: "string",
            ttl: 60,
            length: 5,
            columns: ["value"],
            rows: [["hello"]],
            truncated: false,
          };
        },
        async close() {
          fake.closed += 1;
        },
      };
      return explorer;
    },
  };
  return fake;
}
