/**
 * Child learning test (G1, G5): the agent shows the screen to the child, who reads what is shown.
 * Items are drawn at random so children of the same household cannot learn them by heart.
 */
export type ReadingCardKind = 'letters' | 'digits';

/** Clear capital letters only (no I / O / Q / W / X / Y, easy to confuse or rare in French). */
const LETTERS = 'ABCDEFGHJKLMNPRSTUV'.split('');
const DIGITS = '0123456789'.split('');

/** `count` different items drawn at random. `random` is injectable for tests. */
export function randomReadingItems(
  kind: ReadingCardKind,
  count = 3,
  random: () => number = Math.random
): string[] {
  const pool = [...(kind === 'letters' ? LETTERS : DIGITS)];
  const picked: string[] = [];
  while (picked.length < Math.min(count, pool.length)) {
    const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
    picked.push(pool.splice(index, 1)[0]!);
  }
  return picked;
}
