export type Candidate = { id: string; versionId: string; ordinal: number; kind: string; heading: string | null; content: string };

/**
 * Decides what the model reads, given ranked hits and the passages around them.
 *
 * A long table is stored in parts. Search tends to hit the part that matches the title,
 * while the row that answers the question sits in another, so a hit brings its whole table.
 */
export function chooseContext<T extends Candidate>(ranked: string[], around: T[], budget: number): T[] {
  const at = new Map(around.map((c) => [`${c.versionId}:${c.ordinal}`, c]));
  const byId = new Map(around.map((c) => [c.id, c]));
  const hits = ranked.flatMap((id) => byId.get(id) ?? []);
  const beside = (c: T, step: number) => at.get(`${c.versionId}:${c.ordinal + step}`);

  const restOfTable = (hit: T): T[] => {
    if (hit.kind !== 'table') return [];
    const parts: T[] = [];
    for (const step of [1, -1]) {
      let next = beside(hit, step);
      while (next?.kind === 'table' && next.heading === hit.heading) {
        parts.push(next);
        next = beside(next, step);
      }
    }
    return parts;
  };

  const chosen = new Set<T>();
  let used = 0;
  const wanted = [...hits, ...hits.flatMap(restOfTable), ...hits.flatMap((h) => [beside(h, -1), beside(h, 1)])];
  for (const passage of wanted) {
    if (!passage || chosen.has(passage) || used + passage.content.length > budget) continue;
    chosen.add(passage);
    used += passage.content.length;
  }
  return around.filter((c) => chosen.has(c)); // in reading order
}
