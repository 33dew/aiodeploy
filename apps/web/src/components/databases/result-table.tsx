import type { Cell } from "@aiodeploy/shared";
import { ArrowDown, ArrowUp, Copy, KeyRound, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cellText } from "@/lib/databases";
import { useCopy } from "@/lib/use-copy";

export type ResultColumn = { name: string; type?: string | null; primaryKey?: boolean };

export type SortState = { column: string; direction: "asc" | "desc" } | null;

function columnKeys(columns: ResultColumn[]): string[] {
  const seen = new Map<string, number>();
  return columns.map((column) => {
    const count = seen.get(column.name) ?? 0;
    seen.set(column.name, count + 1);
    return count === 0 ? column.name : `${column.name}~${count}`;
  });
}

export function ResultTable({
  columns,
  rows,
  sort,
  onSort,
  empty,
}: {
  columns: ResultColumn[];
  rows: Cell[][];
  sort?: SortState;
  onSort?: (sort: SortState) => void;
  empty?: ReactNode;
}) {
  const [open, setOpen] = useState<number | null>(null);

  function toggleSort(column: string) {
    if (!onSort) {
      return;
    }
    if (sort?.column !== column) {
      onSort({ column, direction: "asc" });
    } else if (sort.direction === "asc") {
      onSort({ column, direction: "desc" });
    } else {
      onSort(null);
    }
  }

  if (columns.length === 0) {
    return <div className="card-b faint">{empty ?? "No columns."}</div>;
  }

  const openRow = open === null ? undefined : rows[open];
  const keys = columnKeys(columns);

  return (
    <>
      <div className="scroll-x">
        <table className="tbl mono data-tbl">
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th key={keys[index]} title={column.type ?? undefined}>
                  {onSort ? (
                    <button
                      type="button"
                      className="data-th"
                      onClick={() => toggleSort(column.name)}
                      aria-label={`Sort by ${column.name}`}
                    >
                      {column.primaryKey ? (
                        <KeyRound size={11} strokeWidth={1.8} aria-hidden="true" />
                      ) : null}
                      {column.name}
                      {sort?.column === column.name ? (
                        sort.direction === "asc" ? (
                          <ArrowUp size={12} strokeWidth={1.8} aria-hidden="true" />
                        ) : (
                          <ArrowDown size={12} strokeWidth={1.8} aria-hidden="true" />
                        )
                      ) : null}
                    </button>
                  ) : (
                    column.name
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="faint" style={{ fontFamily: "inherit" }}>
                  {empty ?? "No rows."}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable identity
                  key={index}
                  className="cursor-pointer"
                  onClick={() => setOpen(index)}
                >
                  {keys.map((key, cellIndex) => (
                    <td key={key}>
                      <CellView cell={row[cellIndex] ?? null} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {openRow ? <RowDialog columns={columns} row={openRow} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function CellView({ cell }: { cell: Cell }) {
  if (cell === null) {
    return <span className="faint">NULL</span>;
  }
  const text = cellText(cell);
  return (
    <span className="data-cell" title={text.length > 40 ? text.slice(0, 2000) : undefined}>
      {text}
    </span>
  );
}

function RowDialog({
  columns,
  row,
  onClose,
}: {
  columns: ResultColumn[];
  row: Cell[];
  onClose: () => void;
}) {
  const copy = useCopy();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const keys = columnKeys(columns);
  const record = Object.fromEntries(
    columns.map((column, index) => [column.name, row[index] ?? null]),
  );

  return (
    <div className="overlay">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        className="modal relative flex max-h-[76dvh] max-w-[640px] flex-col"
        role="dialog"
        aria-modal="true"
        aria-label="Row details"
      >
        <div className="card-h">
          <h2 className="h2">Row</h2>
          <span className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void copy(JSON.stringify(record, null, 2), "Row copied as JSON")}
            >
              <Copy strokeWidth={1.7} />
              Copy JSON
            </Button>
            <Button size="sm" variant="ghost" icon aria-label="Close" onClick={onClose}>
              <X strokeWidth={1.7} />
            </Button>
          </span>
        </div>
        <dl className="kv m-0 overflow-y-auto p-4">
          {columns.map((column, index) => (
            <RowField key={keys[index]} column={column} cell={row[index] ?? null} />
          ))}
        </dl>
      </div>
    </div>
  );
}

function RowField({ column, cell }: { column: ResultColumn; cell: Cell }) {
  return (
    <>
      <dt className="mono wrap-any" style={{ fontSize: 12 }} title={column.type ?? undefined}>
        {column.name}
      </dt>
      <dd className="mono wrap-any whitespace-pre-wrap" style={{ fontSize: 12 }}>
        {cell === null ? <span className="faint">NULL</span> : cellText(cell)}
      </dd>
    </>
  );
}
