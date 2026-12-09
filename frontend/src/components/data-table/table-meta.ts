import type { RowData } from "@tanstack/react-table";

declare module "@tanstack/react-table" {
  interface ColumnMeta<TData extends RowData, TValue> {
    align?: "left" | "right";
    width?: string;
    skeletonWidth?: string;
    label?: string;
    /**
     * Pin the column to an edge while the table scrolls sideways. `offset` is the summed width
     * of the pinned columns between it and that edge; `divider` draws a rule on its inner side.
     */
    sticky?: { side: "left" | "right"; offset?: string; divider?: boolean };
  }
}
