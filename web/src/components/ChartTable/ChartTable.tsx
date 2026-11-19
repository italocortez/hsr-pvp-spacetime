import { memo } from 'react';
import hidden from '@/styles/visuallyHidden.module.css';

/*
 * A chart's text alternative (S14.5d1, from the reverted S14.5c wrapper): every value as a visually hidden table,
 * built from the same model as the drawing. `columns[0]` heads the row header column; each row's `cells[0]` is its
 * row header. The caller's root must be positioned (the hidden box is placed against it, visuallyHidden.module.css).
 * Memoised: a chart re-renders on every hover step, the table only when its model changes (keep the model in a
 * `useMemo`).
 */

export type ChartTableModel = {
    columns: readonly string[];
    rows: readonly { key: string; cells: readonly string[] }[];
};

export const ChartTable = memo(function ChartTable({
    caption,
    table,
}: {
    caption: string;
    table: ChartTableModel;
}) {
    if (table.rows.length === 0) return null;
    // The hidden box wraps the table: a table is never narrower than its content, so a 1px table of 31 columns
    // still stretched the page on a phone (S14.5d2 fix pass, 390 and 320 px); the 1px div clips it.
    return (
        <div className={hidden.visuallyHidden}>
            <ChartTableBody caption={caption} table={table} />
        </div>
    );
});

function ChartTableBody({ caption, table }: { caption: string; table: ChartTableModel }) {
    return (
        <table>
            <caption>{caption}</caption>
            <thead>
                <tr>
                    {table.columns.map((c, i) => (
                        // Columns are fixed per table and two series may share a label: keys by place.
                        // biome-ignore lint/suspicious/noArrayIndexKey: the column order is the identity
                        <th key={i} scope="col">
                            {c}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {table.rows.map((row) => (
                    <tr key={row.key}>
                        {table.columns.map((_, i) =>
                            i === 0 ? (
                                <th key="head" scope="row">
                                    {row.cells[i]}
                                </th>
                            ) : (
                                // biome-ignore lint/suspicious/noArrayIndexKey: the column order is the identity
                                <td key={i}>{row.cells[i]}</td>
                            ),
                        )}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
