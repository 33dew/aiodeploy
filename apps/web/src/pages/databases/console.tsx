import type { DatabaseDetail, QueryResponse, QueryResult } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Play, Terminal } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useCurrentDatabase } from "@/components/databases/database-context";
import { ResultTable } from "@/components/databases/result-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { api } from "@/lib/api";
import { toCsv } from "@/lib/databases";
import { errorMessage } from "@/lib/form-errors";
import { useCopy } from "@/lib/use-copy";

const QueryEditor = lazy(() => import("@/components/databases/query-editor"));

const HISTORY_LIMIT = 20;

type ConsoleKind = {
  language: string;
  starter: string;
  hint: string;
};

function consoleKind(database: DatabaseDetail): ConsoleKind {
  if (database.capabilities.console === "mongo") {
    return {
      language: "json",
      starter: '{ "find": "orders", "filter": {}, "limit": 20 }',
      hint: 'Runs a database command written as JSON, e.g. { "count": "orders" } or { "listCollections": 1 }.',
    };
  }
  if (database.capabilities.console === "redis") {
    return {
      language: "plaintext",
      starter: "INFO keyspace",
      hint: "One command per run, e.g. GET session:1 or HGETALL user:42. Blocking commands are refused.",
    };
  }
  return {
    language: "sql",
    starter:
      database.engine === "mysql"
        ? "show tables;"
        : "select table_name\nfrom information_schema.tables\nwhere table_schema = 'public';",
    hint: "Runs as the database user with full access. Results stop at 1,000 rows.",
  };
}

function historyKey(id: string): string {
  return `aio.console.${id}`;
}

function readHistory(id: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(historyKey(id)) ?? "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function writeHistory(id: string, history: string[]) {
  try {
    localStorage.setItem(historyKey(id), JSON.stringify(history));
  } catch {}
}

export function DatabaseConsolePage() {
  const database = useCurrentDatabase();
  if (database.status !== "running" && database.status !== "unhealthy") {
    return (
      <section className="card">
        <EmptyState
          icon={Terminal}
          title="The database is not running"
          description="Start it to run queries."
        />
      </section>
    );
  }
  return <Console key={database.id} database={database} />;
}

function Console({ database }: { database: DatabaseDetail }) {
  const kind = consoleKind(database);
  const queryClient = useQueryClient();
  const [history, setHistory] = useState(() => readHistory(database.id));
  const [text, setText] = useState(() => history[0] ?? kind.starter);
  const [result, setResult] = useState<QueryResult | null>(null);

  const run = useMutation({
    mutationFn: (query: string) =>
      api<QueryResponse>(`/databases/${database.id}/query`, {
        method: "POST",
        body: { query },
      }).then((response) => response.result),
    onMutate: (query) => {
      const next = [query, ...history.filter((item) => item !== query)].slice(0, HISTORY_LIMIT);
      setHistory(next);
      writeHistory(database.id, next);
    },
    onSuccess: (value) => {
      setResult(value);
      void queryClient.invalidateQueries({ queryKey: ["databases", database.id, "tables"] });
      void queryClient.invalidateQueries({ queryKey: ["databases", database.id, "browse"] });
    },
    onError: () => setResult(null),
  });

  function submit() {
    const query = text.trim();
    if (query && !run.isPending) {
      run.mutate(query);
    }
  }

  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-2">
        <span className="flex min-w-0 items-center gap-2">
          {history.length > 0 ? (
            <select
              className="input mono"
              style={{ width: "auto", maxWidth: 260, height: 28, fontSize: 12 }}
              aria-label="Query history"
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  setText(event.target.value);
                }
              }}
            >
              <option value="">History</option>
              {history.map((item) => (
                <option key={item} value={item}>
                  {item.replace(/\s+/g, " ").slice(0, 80)}
                </option>
              ))}
            </select>
          ) : null}
          <span className="tag">read/write</span>
        </span>
        <Button size="sm" variant="pri" disabled={run.isPending || !text.trim()} onClick={submit}>
          {run.isPending ? (
            <span className="spin" style={{ width: 12, height: 12 }} />
          ) : (
            <Play strokeWidth={1.7} />
          )}
          Run
          <span
            className="kbd hidden sm:inline-flex"
            style={{ background: "transparent", color: "inherit" }}
          >
            ⌘↵
          </span>
        </Button>
      </div>
      <Suspense fallback={<div className="data-editor" />}>
        <QueryEditor language={kind.language} value={text} onChange={setText} onRun={submit} />
      </Suspense>
      <div className="faint border-t px-3.5 py-2" style={{ fontSize: 12 }}>
        {kind.hint}
      </div>
      {run.isError ? (
        <div className="border-t p-3.5">
          <Callout tone="err">
            <span className="mono wrap-any whitespace-pre-wrap" style={{ fontSize: 12 }}>
              {errorMessage(run.error) ?? "The query failed."}
            </span>
          </Callout>
        </div>
      ) : null}
      {result ? <ResultView result={result} /> : null}
    </section>
  );
}

function ResultView({ result }: { result: QueryResult }) {
  const copy = useCopy();
  const columns = result.columns.map((column) => column.name);
  const summary =
    result.columns.length > 0
      ? `${result.rows.length.toLocaleString("en-US")} ${result.rows.length === 1 ? "row" : "rows"}`
      : result.rowCount !== null
        ? `${result.rowCount.toLocaleString("en-US")} affected`
        : null;

  return (
    <>
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t border-b px-3.5 py-2"
        style={{ background: "var(--s2)", fontSize: 12 }}
      >
        <span className="flex flex-wrap items-center gap-2.5">
          <Badge tone="run" indicator="none">
            {result.command ?? "Success"}
          </Badge>
          {summary ? <span className="muted">{summary}</span> : null}
          <span className="faint mono">{result.durationMs} ms</span>
          {result.truncated ? (
            <span style={{ color: "var(--warn)" }}>first 1,000 rows only</span>
          ) : null}
        </span>
        {result.columns.length > 0 ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void copy(toCsv(columns, result.rows), "Copied as CSV")}
          >
            <Copy strokeWidth={1.7} />
            Copy as CSV
          </Button>
        ) : null}
      </div>
      {result.columns.length > 0 ? (
        <ResultTable
          columns={result.columns.map((column) => ({ name: column.name, type: column.type }))}
          rows={result.rows}
          empty="The query returned no rows."
        />
      ) : null}
    </>
  );
}
