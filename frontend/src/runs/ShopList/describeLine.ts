export function describeLine(line: {
  quantity: number;
  name: string;
  coffee_choice: string | null;
}) {
  return `${line.quantity} × ${line.name}${line.coffee_choice ? ` · ${line.coffee_choice}` : ''}`;
}
