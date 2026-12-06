import {
  type BrowseFilter,
  type BrowseRequest,
  type BrowseResponse,
  type DatabaseDetail,
  type DataTable,
  FILTER_OPS,
  type FilterOp,
  PAGE_SIZES,
  type RedisKeysResponse,
  type RedisValueResponse,
} from "@aiodeploy/shared";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Filter, Key, Plus, RefreshCw, Search, X } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { useCurrentDatabase } from "@/components/databases/database-context";
import { ResultTable, type SortState } from "@/components/databases/result-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { api } from "@/lib/api";
import { DATA_LABELS, tablesQuery } from "@/lib/databases";
import { errorMessage } from "@/lib/form-errors";

const OP_LABELS: Record<FilterOp, string> = {
  eq: "=",
  neq: "≠",
  contains: "contains",
  starts: "starts with",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  null: "is null",
  notnull: "is not null",
};

const NO_VALUE: FilterOp[] = ["null", "notnull"];

const numberFormat = new Intl.NumberFormat("en-US");

function tableKey(table: Pick<DataTable, "schema" | "name">): string {
  return table.schema ? `${table.schema}.${table.name}` : table.name;
}

export function DatabaseDataPage() {
  const database = useCurrentDatabase();
  if (database.status !== "running" && database.status !== "unhealthy") {
    return (
      <section className="card">
        <EmptyState
          icon={Search}
          title="The database is not running"
          description="Start it to browse its data."
        />
      </section>
    );
  }
  return database.capabilities.keys ? (
    <KeyBrowser database={database} />
  ) : (
    <TableBrowser database={database} />
  );
}

function TableBrowser({ database }: { database: DatabaseDetail }) {
  const tables = useQuery(tablesQuery(database.id));
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const labels = DATA_LABELS[database.capabilities.console];

  const visible = useMemo(
    () =>
      (tables.data ?? []).filter((table) =>
        tableKey(table).toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [tables.data, search],
  );
  const current =
    tables.data?.find((table) => tableKey(table) === selected) ?? tables.data?.[0] ?? null;

  return (
    <div className="data-split">
      <section className="card data-nav">
        <div className="card-h">
          <h2 className="h2">{labels.data}</h2>
          <Button
            size="sm"
            variant="ghost"
            icon
            aria-label={`Reload ${labels.data.toLowerCase()}`}
            disabled={tables.isFetching}
            onClick={() => void tables.refetch()}
          >
            <RefreshCw strokeWidth={1.7} />
          </Button>
        </div>
        {(tables.data?.length ?? 0) > 8 ? (
          <div className="px-3 pb-2.5">
            <input
              className="input"
              placeholder={`Find a ${labels.item}`}
              aria-label={`Find a ${labels.item}`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        ) : null}
        {tables.isError ? (
          <div className="card-b">
            <Callout tone="err">{errorMessage(tables.error) ?? "Could not load."}</Callout>
          </div>
        ) : tables.data === undefined ? (
          <div className="card-b flex flex-col gap-2">
            <span className="skel" style={{ height: 14 }} />
            <span className="skel" style={{ height: 14 }} />
            <span className="skel" style={{ height: 14 }} />
          </div>
        ) : tables.data.length === 0 ? (
          <div className="card-b faint">No {labels.data.toLowerCase()} yet.</div>
        ) : (
          <div className="data-list">
            {visible.map((table) => (
              <button
                key={tableKey(table)}
                type="button"
                className="data-item"
                aria-current={current && tableKey(current) === tableKey(table) ? "true" : undefined}
                onClick={() => setSelected(tableKey(table))}
              >
                <span className="trunc flex-1">
                  {table.schema && table.schema !== "public" ? (
                    <span className="faint">{table.schema}.</span>
                  ) : null}
                  {table.name}
                </span>
                {table.kind === "view" ? <span className="tag">view</span> : null}
                {table.rows !== null ? (
                  <span className="faint" style={{ fontSize: 11 }}>
                    {numberFormat.format(table.rows)}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </section>
      <div className="data-main">
        {current ? (
          <TableView key={tableKey(current)} database={database} table={current} />
        ) : tables.data?.length === 0 ? (
          <section className="card">
            <EmptyState
              icon={Search}
              title={`No ${labels.data.toLowerCase()} yet`}
              description={`Create some from your app or the ${labels.console.toLowerCase()}, then come back here.`}
            />
          </section>
        ) : null}
      </div>
    </div>
  );
}

type DraftFilter = BrowseFilter & { id: number };

let filterSeq = 0;

function TableView({ database, table }: { database: DatabaseDetail; table: DataTable }) {
  const capabilities = database.capabilities;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [sort, setSort] = useState<SortState>(null);
  const [drafts, setDrafts] = useState<DraftFilter[]>([]);
  const [filters, setFilters] = useState<BrowseFilter[]>([]);
  const [jsonDraft, setJsonDraft] = useState("");
  const [json, setJson] = useState("");

  const request: BrowseRequest = {
    table: table.name,
    schema: table.schema,
    page,
    pageSize,
    sort,
    filters,
    query: json,
  };
  const browse = useQuery({
    queryKey: ["databases", database.id, "browse", request],
    queryFn: () =>
      api<BrowseResponse>(`/databases/${database.id}/browse`, {
        method: "POST",
        body: request,
      }).then((response) => response.result),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const result = browse.data;
  const columns = result?.columns ?? [];

  function apply(event: FormEvent) {
    event.preventDefault();
    setFilters(drafts.map(({ id: _id, ...filter }) => filter));
    setJson(jsonDraft.trim());
    setPage(1);
  }

  function addFilter() {
    const column = columns[0]?.name;
    if (column) {
      filterSeq += 1;
      setDrafts([...drafts, { id: filterSeq, column, op: "eq", value: "" }]);
    }
  }

  function updateDraft(id: number, patch: Partial<BrowseFilter>) {
    setDrafts(drafts.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)));
  }

  const total = result?.total ?? null;
  const first = result && result.rows.length > 0 ? (result.page - 1) * result.pageSize + 1 : 0;
  const last = result && first > 0 ? first + result.rows.length - 1 : 0;
  const hasNext = result
    ? total !== null
      ? result.page * result.pageSize < total
      : result.rows.length === result.pageSize
    : false;
  const dirty =
    JSON.stringify(drafts.map(({ id: _id, ...filter }) => filter)) !== JSON.stringify(filters) ||
    jsonDraft.trim() !== json;

  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <form onSubmit={apply} className="flex flex-col gap-2 border-b px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <h2 className="h2 mono trunc">{tableKey(table)}</h2>
            {browse.isFetching ? <span className="spin" style={{ width: 12, height: 12 }} /> : null}
          </span>
          <span className="flex items-center gap-1.5">
            {capabilities.columnFilters ? (
              <Button size="sm" variant="ghost" disabled={columns.length === 0} onClick={addFilter}>
                <Plus strokeWidth={1.7} />
                Filter
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              icon
              aria-label="Reload rows"
              onClick={() => void browse.refetch()}
            >
              <RefreshCw strokeWidth={1.7} />
            </Button>
          </span>
        </div>
        {capabilities.jsonFilter ? (
          <div className="flex gap-2">
            <input
              className="input mono flex-1"
              style={{ fontSize: 12 }}
              placeholder='Filter, e.g. { "status": "paid", "total": { "$gt": 100 } }'
              aria-label="Filter as JSON"
              value={jsonDraft}
              onChange={(event) => setJsonDraft(event.target.value)}
            />
            <Button type="submit" size="sm" variant={dirty ? "pri" : "default"}>
              <Filter strokeWidth={1.7} />
              Apply
            </Button>
          </div>
        ) : null}
        {drafts.map((draft) => (
          <div key={draft.id} className="flex flex-wrap items-center gap-2">
            <select
              className="input mono"
              style={{ width: "auto", maxWidth: 200, height: 30, fontSize: 12 }}
              aria-label="Column"
              value={draft.column}
              onChange={(event) => updateDraft(draft.id, { column: event.target.value })}
            >
              {columns.map((column) => (
                <option key={column.name} value={column.name}>
                  {column.name}
                </option>
              ))}
            </select>
            <select
              className="input"
              style={{ width: "auto", height: 30, fontSize: 12 }}
              aria-label="Condition"
              value={draft.op}
              onChange={(event) => updateDraft(draft.id, { op: event.target.value as FilterOp })}
            >
              {FILTER_OPS.map((op) => (
                <option key={op} value={op}>
                  {OP_LABELS[op]}
                </option>
              ))}
            </select>
            {NO_VALUE.includes(draft.op) ? null : (
              <input
                className="input mono min-w-[120px] flex-1"
                style={{ height: 30, fontSize: 12 }}
                aria-label="Value"
                value={draft.value}
                onChange={(event) => updateDraft(draft.id, { value: event.target.value })}
              />
            )}
            <Button
              size="sm"
              variant="ghost"
              icon
              aria-label="Remove filter"
              onClick={() => setDrafts(drafts.filter((item) => item.id !== draft.id))}
            >
              <X strokeWidth={1.7} />
            </Button>
          </div>
        ))}
        {capabilities.columnFilters && (drafts.length > 0 || filters.length > 0) ? (
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant={dirty ? "pri" : "default"}>
              <Filter strokeWidth={1.7} />
              Apply filters
            </Button>
          </div>
        ) : null}
      </form>
      {browse.isError ? (
        <div className="card-b">
          <Callout tone="err">{errorMessage(browse.error) ?? "Could not load rows."}</Callout>
        </div>
      ) : result === undefined ? (
        <div className="card-b flex flex-col gap-2">
          <span className="skel" style={{ height: 16 }} />
          <span className="skel" style={{ height: 16 }} />
          <span className="skel" style={{ height: 16 }} />
        </div>
      ) : (
        <ResultTable
          columns={result.columns}
          rows={result.rows}
          sort={sort}
          onSort={(next) => {
            setSort(next);
            setPage(1);
          }}
          empty={filters.length > 0 || json ? "No rows match these filters." : "This is empty."}
        />
      )}
      {result ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2"
          style={{ fontSize: 12 }}
        >
          <span className="muted">
            {result.rows.length === 0
              ? "No rows"
              : `${numberFormat.format(first)}–${numberFormat.format(last)}${
                  total !== null ? ` of ${numberFormat.format(total)}` : ""
                }`}
          </span>
          <span className="flex items-center gap-1.5">
            <select
              className="input"
              style={{ width: "auto", height: 28, fontSize: 12 }}
              aria-label="Rows per page"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="ghost"
              icon
              aria-label="Previous page"
              disabled={page <= 1 || browse.isFetching}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft strokeWidth={1.7} />
            </Button>
            <span className="mono">{page}</span>
            <Button
              size="sm"
              variant="ghost"
              icon
              aria-label="Next page"
              disabled={!hasNext || browse.isFetching}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight strokeWidth={1.7} />
            </Button>
          </span>
        </div>
      ) : null}
    </section>
  );
}

function formatTtl(ttl: number | null): string {
  if (ttl === null || ttl < 0) {
    return "no expiry";
  }
  if (ttl < 120) {
    return `expires in ${ttl}s`;
  }
  if (ttl < 7200) {
    return `expires in ${Math.round(ttl / 60)}m`;
  }
  return `expires in ${Math.round(ttl / 3600)}h`;
}

function KeyBrowser({ database }: { database: DatabaseDetail }) {
  const [draft, setDraft] = useState("*");
  const [pattern, setPattern] = useState("*");
  const [selected, setSelected] = useState<string | null>(null);

  const keys = useInfiniteQuery({
    queryKey: ["databases", database.id, "keys", pattern],
    queryFn: ({ pageParam }) =>
      api<RedisKeysResponse>(
        `/databases/${database.id}/keys?${new URLSearchParams({ pattern, cursor: pageParam })}`,
      ).then((response) => response.result),
    initialPageParam: "0",
    getNextPageParam: (last) => (last.cursor === "0" ? undefined : last.cursor),
    retry: false,
  });
  const all = keys.data?.pages.flatMap((page) => page.keys) ?? [];

  return (
    <div className="data-split">
      <section className="card data-nav">
        <form
          className="flex gap-2 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            setPattern(draft.trim() || "*");
          }}
        >
          <input
            className="input mono flex-1"
            style={{ fontSize: 12 }}
            aria-label="Key pattern"
            placeholder="session:*"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type="submit" size="sm" icon aria-label="Search keys">
            <Search strokeWidth={1.7} />
          </Button>
        </form>
        {keys.isError ? (
          <div className="card-b">
            <Callout tone="err">{errorMessage(keys.error) ?? "Could not load keys."}</Callout>
          </div>
        ) : keys.data === undefined ? (
          <div className="card-b flex flex-col gap-2">
            <span className="skel" style={{ height: 14 }} />
            <span className="skel" style={{ height: 14 }} />
          </div>
        ) : (
          <div className="data-list">
            {all.length === 0 && !keys.hasNextPage ? (
              <div className="faint border-t px-3.5 py-3" style={{ fontSize: 12.5 }}>
                No keys match <span className="mono">{pattern}</span>.
              </div>
            ) : null}
            {all.map((item) => (
              <button
                key={item.key}
                type="button"
                className="data-item"
                aria-current={selected === item.key ? "true" : undefined}
                onClick={() => setSelected(item.key)}
              >
                <span className="trunc flex-1">{item.key}</span>
                <span className="tag">{item.type}</span>
              </button>
            ))}
            {keys.hasNextPage ? (
              <div className="border-t p-2.5">
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full"
                  disabled={keys.isFetchingNextPage}
                  onClick={() => void keys.fetchNextPage()}
                >
                  {keys.isFetchingNextPage ? "Scanning…" : "Scan more"}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </section>
      <div className="data-main">
        {selected ? (
          <KeyValue key={selected} database={database} keyName={selected} />
        ) : (
          <section className="card">
            <EmptyState
              icon={Key}
              title="Pick a key"
              description="Its value, type and expiry show up here."
            />
          </section>
        )}
      </div>
    </div>
  );
}

function KeyValue({ database, keyName }: { database: DatabaseDetail; keyName: string }) {
  const value = useQuery({
    queryKey: ["databases", database.id, "key", keyName],
    queryFn: () =>
      api<RedisValueResponse>(
        `/databases/${database.id}/keys/value?${new URLSearchParams({ key: keyName })}`,
      ).then((response) => response.result),
    retry: false,
  });
  const data = value.data;

  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="h2 mono wrap-any">{keyName}</h2>
          {data ? (
            <>
              <Badge tone="info" indicator="none">
                {data.type}
              </Badge>
              <span className="faint" style={{ fontSize: 12 }}>
                {formatTtl(data.ttl)}
                {data.length !== null ? ` · ${numberFormat.format(data.length)} items` : ""}
              </span>
            </>
          ) : null}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon
          aria-label="Reload value"
          disabled={value.isFetching}
          onClick={() => void value.refetch()}
        >
          <RefreshCw strokeWidth={1.7} />
        </Button>
      </div>
      {value.isError ? (
        <div className="card-b">
          <Callout tone="err">{errorMessage(value.error) ?? "Could not load the value."}</Callout>
        </div>
      ) : data === undefined ? (
        <div className="card-b">
          <span className="skel" style={{ height: 16 }} />
        </div>
      ) : (
        <>
          <ResultTable
            columns={data.columns.map((name) => ({ name }))}
            rows={data.rows}
            empty="The key no longer exists."
          />
          {data.truncated ? (
            <div className="faint border-t px-3.5 py-2" style={{ fontSize: 12 }}>
              Showing the first {numberFormat.format(data.rows.length)} items.
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
