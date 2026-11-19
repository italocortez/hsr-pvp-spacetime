import hidden from '@/styles/visuallyHidden.module.css';

/*
 * A chart's text alternative (S14.5d1, from the reverted S14.5c wrapper): every value as a visually hidden table,
 * built from the same model as the drawing. `columns[0]` heads the row header column; each row's `cells[0]` is its
 * row header. The caller's root must be positioned (the hidden box is placed against it, visuallyHidden.module.css).
 */

export type ChartTableModel = {
    columns: readonly string[];
    rows: readonly { key: string; cells: readonly string[] }[];
};

export function ChartTable({ caption, table }: { caption: string; table: ChartTableModel }) {
    if (table.rows.length === 0) return null;
    return (
        <table className={hidden.visuallyHidden}>
            <caption>{caption}</caption>
            <thead>
                <tr>
                    {table.columns.map((c) => (
                        <th key={c} scope="col">
                            {c}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {table.rows.map((row) => (
                    <tr key={row.key}>
                        {table.columns.map((column, i) =>
                            i === 0 ? (
                                <th key={column} scope="row">
                                    {row.cells[i]}
                                </th>
                            ) : (
                                <td key={column}>{row.cells[i]}</td>
                            ),
                        )}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
