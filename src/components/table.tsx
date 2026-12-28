import type { ReactNode } from "react";
import { classNames } from "./class-names";
import { SkeletonBlock } from "./skeleton";

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** Right-aligned, so amounts line up. */
  numeric?: boolean;
  /** The cell that names the row. */
  rowHeader?: boolean;
}

interface TableProps<Row> {
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** An EmptyState, shown when there are no rows. */
  empty: ReactNode;
  status?: "ready" | "loading" | "error";
  /** An ErrorState, shown when status is "error". */
  error?: ReactNode;
}

const loadingRows = 5;

export function Table<Row>({ caption, columns, rows, rowKey, empty, status = "ready", error }: TableProps<Row>) {
  const cellClasses = (column: Column<Row>) =>
    classNames("px-4 py-3", column.numeric ? "text-right whitespace-nowrap" : "text-left [overflow-wrap:anywhere]");

  if (status === "error") return <div className="border border-line bg-surface">{error}</div>;
  if (status === "ready" && rows.length === 0) return <div className="border border-line bg-surface">{empty}</div>;

  return (
    <div className="border border-line bg-surface">
      {status === "loading" && (
        <p role="status" className="sr-only">
          Loading {caption.charAt(0).toLowerCase() + caption.slice(1)}
        </p>
      )}
      {/* A wide table scrolls here. It can be focused, so the keyboard can scroll it too. */}
      <div role="region" aria-label={caption} tabIndex={0} className="overflow-x-auto">
        <table className="w-full border-collapse text-sm" aria-busy={status === "loading"}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-ink-muted">
              {columns.map((column) => (
                <th key={column.key} scope="col" className={classNames(cellClasses(column), "font-medium")}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {status === "loading"
              ? Array.from({ length: loadingRows }, (_, index) => (
                  <tr key={index} aria-hidden="true" className="border-b border-line last:border-b-0">
                    {columns.map((column) => (
                      <td key={column.key} className={cellClasses(column)}>
                        <SkeletonBlock className={classNames("h-5 w-24", column.numeric && "ml-auto")} />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <tr key={rowKey(row)} className="border-b border-line last:border-b-0">
                    {columns.map((column) => {
                      const Cell = column.rowHeader ? "th" : "td";
                      return (
                        <Cell
                          key={column.key}
                          {...(column.rowHeader ? { scope: "row" } : {})}
                          className={classNames(cellClasses(column), column.rowHeader && "font-medium")}
                        >
                          {column.cell(row)}
                        </Cell>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
