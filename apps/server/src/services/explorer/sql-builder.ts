import type { BrowseFilter, BrowseInput, DataColumn } from "@aiodeploy/shared";
import { AppError } from "../../lib/errors.ts";

export type Dialect = {
  quote(identifier: string): string;
  placeholder(index: number): string;
  asText(expression: string): string;
  like: string;
};

export const postgresDialect: Dialect = {
  quote: (identifier) => `"${identifier.replace(/"/g, '""')}"`,
  placeholder: (index) => `$${index}`,
  asText: (expression) => `${expression}::text`,
  like: "ILIKE",
};

export const mysqlDialect: Dialect = {
  quote: (identifier) => `\`${identifier.replace(/`/g, "``")}\``,
  placeholder: () => "?",
  asText: (expression) => `CAST(${expression} AS CHAR)`,
  like: "LIKE",
};

export type BuiltQuery = { text: string; values: string[] };

const COMPARISON: Partial<Record<BrowseFilter["op"], string>> = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
};

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function columnOf(columns: DataColumn[], name: string): DataColumn {
  const column = columns.find((item) => item.name === name);
  if (!column) {
    throw new AppError(400, "unknown_column", `Column "${name}" does not exist`);
  }
  return column;
}

export function buildWhere(
  dialect: Dialect,
  columns: DataColumn[],
  filters: BrowseFilter[],
): BuiltQuery {
  const parts: string[] = [];
  const values: string[] = [];
  for (const filter of filters) {
    const column = dialect.quote(columnOf(columns, filter.column).name);
    if (filter.op === "null") {
      parts.push(`${column} IS NULL`);
      continue;
    }
    if (filter.op === "notnull") {
      parts.push(`${column} IS NOT NULL`);
      continue;
    }
    if (filter.op === "contains" || filter.op === "starts") {
      const pattern =
        filter.op === "contains" ? `%${escapeLike(filter.value)}%` : `${escapeLike(filter.value)}%`;
      values.push(pattern);
      parts.push(`${dialect.asText(column)} ${dialect.like} ${dialect.placeholder(values.length)}`);
      continue;
    }
    values.push(filter.value);
    parts.push(`${column} ${COMPARISON[filter.op]} ${dialect.placeholder(values.length)}`);
  }
  return { text: parts.length > 0 ? ` WHERE ${parts.join(" AND ")}` : "", values };
}

export function buildBrowse(
  dialect: Dialect,
  target: string,
  columns: DataColumn[],
  input: Pick<BrowseInput, "filters" | "sort" | "page" | "pageSize">,
): { select: BuiltQuery; count: BuiltQuery } {
  const where = buildWhere(dialect, columns, input.filters);
  let order = "";
  if (input.sort) {
    const column = dialect.quote(columnOf(columns, input.sort.column).name);
    const direction = input.sort.direction === "desc" ? "DESC" : "ASC";
    order = ` ORDER BY ${column} ${direction}`;
  } else {
    const keys = columns.filter((column) => column.primaryKey);
    if (keys.length > 0) {
      order = ` ORDER BY ${keys.map((column) => dialect.quote(column.name)).join(", ")}`;
    }
  }
  const offset = (input.page - 1) * input.pageSize;
  return {
    select: {
      text: `SELECT * FROM ${target}${where.text}${order} LIMIT ${input.pageSize} OFFSET ${offset}`,
      values: where.values,
    },
    count: { text: `SELECT COUNT(*) AS total FROM ${target}${where.text}`, values: where.values },
  };
}
