import type { RequestInput } from '@/shared/api/api';

export const maxQuantity = 2147483647;
export const maxLines = 200;
export function draftTotal(lines: { unit_price: string; quantity: number }[]) {
  const cents = lines.reduce(
    (sum, line) =>
      sum +
      BigInt(Math.round(Number(line.unit_price) * 100)) * BigInt(line.quantity),
    0n,
  );
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

export function requestInput({
  item_id,
  quantity,
  note,
  coffee_choice,
}: RequestInput) {
  return { item_id, quantity, note, coffee_choice };
}

/** Moves one line's quantity by one and drops the line at zero. */
export function adjustLine<T extends { quantity: number }>(
  lines: T[],
  target: T,
  delta: 1 | -1,
) {
  return lines
    .map((row) =>
      row === target ? { ...row, quantity: row.quantity + delta } : row,
    )
    .filter((row) => row.quantity > 0);
}
