/**
 * Interpreta uma seleção de páginas como "1-3, 5, 8-" (numeração a partir de 1).
 * "8-" vai até a última página e "-3" vai da primeira até a 3.
 * Devolve os índices (a partir de 0) ou uma mensagem de erro.
 */
export function parsePageRange(
  input: string,
  total: number,
): { indices: Set<number> } | { error: string } {
  const indices = new Set<number>();
  const parts = input
    .replace(/\s*[-–]\s*/g, "-") // "1 - 3" → "1-3"
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return { error: "Digite as páginas, por exemplo: 1-3, 5" };

  for (const part of parts) {
    const match = /^(\d*)\s*[-–]\s*(\d*)$/.exec(part) ?? /^(\d+)$/.exec(part);
    if (!match) return { error: `Não entendi "${part}". Use números e intervalos, como 1-3, 5` };
    const isRange = match.length === 3;
    const from = match[1] ? Number(match[1]) : 1;
    const to = isRange ? (match[2] ? Number(match[2]) : total) : from;
    if (isRange && !match[1] && !match[2]) return { error: `Intervalo vazio: "${part}"` };
    if (from < 1 || to < 1 || from > total || to > total) {
      return { error: `A página ${Math.max(from, to)} não existe (o documento tem ${total})` };
    }
    for (let n = Math.min(from, to); n <= Math.max(from, to); n += 1) indices.add(n - 1);
  }
  return { indices };
}
