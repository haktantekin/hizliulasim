export const CATEGORY_POSTS_PER_PAGE = 20;

export function parseCategoryPage(value: string | string[] | undefined): number | null {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;

  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

export function categoryPagePath(pathname: string, page: number): string {
  return page === 1 ? pathname : `${pathname}?page=${page}`;
}
