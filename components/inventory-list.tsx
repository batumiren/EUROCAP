import type { InventoryItem } from "@/lib/types";
import { Badge, ConditionBadge, formatDate } from "@/components/ui";
import styles from "./inventory-list.module.css";

const headings = [
  "ნივთის კოდი", "დასახელება", "ოთახი", "რაოდენობა", "მდგომარეობა", "სტატუსი",
  "ბოლო შემოწმების თარიღი", "აღწერა / შენიშვნა", "პასუხისმგებელი პირი",
  "რეგისტრაციის თარიღი", "მოქმედებები",
];

export function InventoryList({ items, onDetail, onEdit, onArchive }: {
  items: InventoryItem[];
  onDetail: (item: InventoryItem) => void;
  onEdit: (item: InventoryItem) => void;
  onArchive: (item: InventoryItem) => void;
}) {
  return <div className={`card ${styles.container}`}>
    <table role="table" aria-label="ინვენტარის ჩანაწერები" className={styles.table}>
      <thead role="rowgroup"><tr role="row">{headings.map(heading => <th key={heading} role="columnheader" scope="col">{heading}</th>)}</tr></thead>
      <tbody role="rowgroup">{items.map(item => {
        const cells = [
          <button className="text-left font-semibold text-blue-700 hover:underline" onClick={() => onDetail(item)}>{item.code}</button>,
          <span className={`${styles.clamp} font-medium`} title={item.name}>{item.name}</span>,
          <span className={styles.clamp} title={item.room_name}>{item.room_name}</span>,
          item.quantity,
          <ConditionBadge value={item.condition} />,
          <Badge tone={item.status === "გამოყენებაში" ? "blue" : "slate"}>{item.status}</Badge>,
          formatDate(item.last_inspected_at),
          <span className={`${styles.clamp} text-slate-600`} title={item.notes || undefined}>{item.notes || "—"}</span>,
          <span className={styles.clamp} title={item.responsible_person || undefined}>{item.responsible_person || "—"}</span>,
          formatDate(item.registered_at),
          item.archived_at ? <Badge>მხოლოდ ისტორია</Badge> : <div className="flex flex-wrap gap-x-2 gap-y-1">
            <button className="text-left text-blue-700 hover:underline" onClick={() => onEdit(item)}>რედაქტირება</button>
            <button className="text-left text-red-700 hover:underline" onClick={() => onArchive(item)}>არქივი</button>
          </div>,
        ];
        return <tr key={item.id} role="row" className="hover:bg-slate-50">
          {cells.map((cell, index) => <td key={headings[index]} role="cell">
            <span aria-hidden="true" className={styles.label}>{headings[index]}</span>
            {cell}
          </td>)}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
