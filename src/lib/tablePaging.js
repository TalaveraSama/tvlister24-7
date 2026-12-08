/** Clamp stale pages after filtering/deletion, without mutating the source. */
export function paginateRows(rows, page = 1, pageSize = 25) {
  const size = [25, 50, 100, 250].includes(Number(pageSize)) ? Number(pageSize) : 25;
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const safePage = Math.min(totalPages, Math.max(1, Math.trunc(Number(page)) || 1));
  const from = (safePage - 1) * size;
  return { rows: rows.slice(from, from + size), page: safePage, pageSize: size, total: rows.length, totalPages };
}
