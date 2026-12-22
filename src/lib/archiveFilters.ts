import type { BlogCategory } from '../types/WordPress';

export type ArchiveTerm = { id: number; name: string; slug: string };
export type ArchiveSelection = { il: string; kategori: string };
export type ArchiveFilters = {
  cities: ArchiveTerm[];
  abroad: ArchiveTerm[];
  categories: ArchiveTerm[];
  selection: ArchiveSelection;
  categoryId: number;
  tagId?: number;
};

const schedules = [
  { slug: 'tren-seferleri', name: 'Tren Saatleri' },
  { slug: 'servis-saatleri', name: 'Servis Saatleri' },
];

// Only location tags belong in the guide picker. Other editorial tags can coexist.
const provinces = new Set(`adana adiyaman afyonkarahisar agri amasya ankara antalya artvin aydin balikesir
  bilecik bingol bitlis bolu burdur bursa canakkale cankiri corum denizli diyarbakir edirne elazig
  erzincan erzurum eskisehir gaziantep giresun gumushane hakkari hatay isparta mersin istanbul izmir
  kars kastamonu kayseri kirklareli kirsehir kocaeli konya kutahya malatya manisa kahramanmaras
  mardin mugla mus nevsehir nigde ordu rize sakarya samsun siirt sinop sivas tekirdag tokat trabzon
  tunceli sanliurfa usak van yozgat zonguldak aksaray bayburt karaman kirikkale batman sirnak bartin
  ardahan igdir yalova karabuk kilis osmaniye duzce`.split(/\s+/));
const foreignDestinations = new Set(['batum', 'bulgaristan', 'kibris', 'mauritius']);

export function supportsArchiveFilters(slug: string) {
  return slug === 'ulasim-rehberi' || slug === 'saat-bilgileri';
}

export function resolveArchiveFilters(
  parent: Pick<BlogCategory, 'id' | 'slug'>,
  children: BlogCategory[],
  tags: ArchiveTerm[],
  query: { il?: string | string[]; kategori?: string | string[] },
): ArchiveFilters | null {
  if (!supportsArchiveFilters(parent.slug)) return null;
  const guide = parent.slug === 'ulasim-rehberi';
  const byName = (a: ArchiveTerm, b: ArchiveTerm) => a.name.localeCompare(b.name, 'tr');
  const cities = guide ? tags.filter(tag => provinces.has(tag.slug)).sort(byName) : [];
  const abroad = guide ? tags.filter(tag => foreignDestinations.has(tag.slug)).sort(byName) : [];
  const categories = guide
    ? children.filter(c => c.parentId === parent.id && c.postCount > 0)
        .map(({ id, slug, name }) => ({ id, slug, name })).sort(byName)
    : schedules.flatMap(type => {
        const tag = tags.find(tag => tag.slug === type.slug);
        return tag ? [{ ...type, id: tag.id }] : [];
      });
  const city = [...cities, ...abroad].find(term => term.slug === query.il);
  const category = categories.find(term => term.slug === query.kategori);
  return {
    cities,
    abroad,
    categories,
    selection: { il: city?.slug ?? '', kategori: category?.slug ?? '' },
    categoryId: guide && category ? category.id : parent.id,
    tagId: guide ? city?.id : category?.id,
  };
}

export function archiveFilterPath(slug: string, selection?: ArchiveSelection) {
  const params = new URLSearchParams();
  if (selection?.il) params.set('il', selection.il);
  let path = '/' + slug;
  if (selection?.kategori) {
    if (slug === 'ulasim-rehberi') path += '/' + selection.kategori;
    else params.set('kategori', selection.kategori);
  }
  return path + (params.size ? '?' + params.toString() : '');
}
