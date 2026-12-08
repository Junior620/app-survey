export type DropdownOption = {
  value: string;
  label: string;
  /** Multiple choice: picking it clears the others (e.g. « Aucun »). */
  exclusive?: boolean;
};

/** Next selection of a multiple choice after tapping `value`. */
export function toggleMulti(
  selected: string[],
  value: string,
  options: DropdownOption[],
  maxSelections?: number | null
): string[] {
  const option = options.find((item) => item.value === value);
  const on = selected.includes(value);
  if (on) return selected.filter((code) => code !== value);
  if (option?.exclusive) return [value];
  const exclusive = new Set(options.filter((item) => item.exclusive).map((item) => item.value));
  const kept = selected.filter((code) => !exclusive.has(code));
  if (maxSelections != null && kept.length >= maxSelections) return kept;
  return [...kept, value];
}

