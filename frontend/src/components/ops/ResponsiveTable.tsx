import type { ReactNode } from "react";
import styles from "./ops.module.css";

export type TableColumn<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
};

export function ResponsiveTable<T>({
  caption,
  rows,
  columns,
  rowKey,
  empty,
}: {
  caption: string;
  rows: T[];
  columns: TableColumn<T>[];
  rowKey: (row: T) => string;
  empty: ReactNode;
}) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col">{column.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td key={column.key}>{column.cell(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={styles.cards} aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)}>
            {columns.map((column) => (
              <p key={column.key}>
                <span className={styles.note}>{column.header}</span>
                <br />
                {column.cell(row)}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
