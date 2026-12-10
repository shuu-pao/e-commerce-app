import { Icon } from '@/ui/Icon';
import { router } from 'expo-router';
import { Drawer } from 'expo-router/drawer';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { hiddenColourNames } from '@/domain/catalog';
import { formatPeso } from '@/domain/money';
import type { Product } from '@/domain/types';
import { matchesSearch, searchWords } from '@/domain/search';
import { useAppState, useLive, useStockLeft } from '@/data/hooks';
import { loadSampleData, sampleDataAllowed } from '@/data/sample';
import { save } from '@/data/store';
import { Button } from '@/ui/Button';
import { CatalogToggle } from '@/ui/CatalogToggle';
import { FilterChips } from '@/ui/FilterChips';
import { Photo } from '@/ui/Photo';
import { Empty } from '@/ui/Screen';
import { RowsSkeleton, useFirstDownload } from '@/ui/Skeleton';
import { colors, fonts, radius, touch } from '@/ui/theme';
import { Txt } from '@/ui/Txt';
import { UndoToast } from '@/ui/UndoToast';

/** The category chips: all products, one category, or products in none (client, round 5). */
const ALL = 'all';
const NONE = 'none';
/** How long the "hidden from the catalog" message stays, with its Undo. */
const TOAST_MS = 8000;

/** Switches a product in or out of the public catalog from its row (round 10). */
function setInCatalog(p: Product, on: boolean) {
  save('products', { ...p, showInCatalog: on });
}

export default function Products() {
  const products = useLive('products');
  const categories = useAppState((s) => s.db.categories);
  const stock = useStockLeft();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(ALL);
  const firstDownload = useFirstDownload();
  const narrow = useWindowDimensions().width < 600;
  // The last row switched, for the message with Undo: a stray tap on the iPad is easy to take back.
  const [switched, setSwitched] = useState<{ id: string; name: string; on: boolean; at: number } | null>(null);
  useEffect(() => {
    if (!switched) return;
    const t = setTimeout(() => setSwitched(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [switched]);

  const live = useMemo(() => Object.values(categories).filter((c) => !c.deleted).sort((a, b) => a.name.localeCompare(b.name)), [categories]);
  const chips = [{ key: ALL, label: 'All products' }, ...live.map((c) => ({ key: c.id, label: c.name })), { key: NONE, label: 'No category' }];
  // A category deleted while it was picked: back to all products.
  const filter = chips.some((c) => c.key === picked) ? picked : ALL;
  const filterName = chips.find((c) => c.key === filter)!.label;

  const shown = useMemo(() => {
    const words = searchWords(query);
    const inFilter = (categoryIds: string[]) => {
      if (filter === ALL) return true;
      if (filter === NONE) return !categoryIds.some((id) => categories[id] && !categories[id].deleted);
      return categoryIds.includes(filter);
    };
    return products
      .filter((p) => inFilter(p.categoryIds) && matchesSearch(p, words))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, categories, filter, query]);

  const nothingMatches = query.trim()
    ? `No products match "${query.trim()}"${filter === ALL ? '' : ` in ${filterName}`}.`
    : filter === NONE
      ? 'Every product is in a category.'
      : `No products in ${filterName} yet.`;

  const inCatalogCount = shown.filter((p) => p.showInCatalog).length;
  const toggle = (p: Product) => {
    const on = !p.showInCatalog;
    setInCatalog(p, on);
    // `at` only tells one switch from the next (a new message, a new 8 s).
    setSwitched((last) => ({ id: p.id, name: p.name, on, at: (last?.at ?? 0) + 1 }));
  };
  const undo = () => {
    const p = switched && products.find((x) => x.id === switched.id);
    if (p && switched) setInCatalog(p, !switched.on);
    setSwitched(null);
  };

  return (
    <View style={{ flex: 1 }}>
      <Drawer.Screen options={{ title: filter === ALL ? 'Products' : `Products · ${filterName}` }} />
      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        style={{ backgroundColor: colors.white }}
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.top}>
            {products.length ? (
              <Txt variant="small">
                {shown.length} {shown.length === 1 ? 'product' : 'products'}{shown.length ? ` · ${inCatalogCount} in catalog, ${shown.length - inCatalogCount} hidden` : ''}
              </Txt>
            ) : null}
            <View style={styles.head}>
              <View style={styles.search}>
                <Icon name="search" size={18} color={colors.muted} />
                <TextInput value={query} onChangeText={setQuery} placeholder="Search products" placeholderTextColor={colors.muted} accessibilityLabel="Search products" style={styles.searchInput} />
              </View>
              <Button label="Add product" icon="add" onPress={() => router.push('/products/new')} />
            </View>
            {products.length ? <FilterChips label="Categories" options={chips} value={filter} onChange={setPicked} /> : null}
          </View>
        }
        ListEmptyComponent={
          firstDownload ? (
            <RowsSkeleton />
          ) : products.length ? (
            <Empty title="Nothing matches" message={nothingMatches} />
          ) : (
            <Empty title="No products yet" message="Add each product with its photo, price, categories and the stock for each colour.">
              {sampleDataAllowed() ? <Button label="Try it with sample products" variant="ghost" onPress={loadSampleData} /> : null}
            </Empty>
          )
        }
        renderItem={({ item: p }) => {
          const counts = p.variants.map((v) => stock.get(v.id) ?? 0);
          const total = counts.reduce((a, b) => a + Math.max(0, b), 0);
          const oversold = counts.some((c) => c < 0);
          const soldOut = p.variants.filter((_, i) => counts[i] <= 0).map((v) => v.name).filter(Boolean);
          const hiddenColours = p.variants.length > 1 ? hiddenColourNames(p).filter(Boolean) : [];
          const cats = p.categoryIds.map((id) => categories[id]).filter((c) => c && !c.deleted).map((c) => c!.name).join(', ');
          return (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`Edit ${p.name}`}
              onPress={() => router.push({ pathname: '/products/[id]', params: { id: p.id } })}
              style={({ hovered }) => [styles.row, hovered && { backgroundColor: colors.surface }]}
            >
              <Photo uri={p.photo ?? p.variants[0]?.photo ?? null} name={p.name} size={56} />
              <View style={styles.text}>
                <Txt weight="semibold" numberOfLines={1}>{p.name}</Txt>
                <Txt variant="small" numberOfLines={1}>{[cats || 'No category', p.variants.length > 1 ? `${p.variants.length} colours` : null].filter(Boolean).join(' · ')}</Txt>
                {oversold ? (
                  <Txt variant="small" weight="bold" color={colors.accent}>Oversold. Check the stock count.</Txt>
                ) : soldOut.length && soldOut.length < p.variants.length ? (
                  <Txt variant="small" color={colors.accent}>Sold out: {soldOut.join(', ')}</Txt>
                ) : null}
                {hiddenColours.length ? (
                  <View style={styles.hiddenLine}>
                    <Icon name="eye-off-outline" size={14} color={colors.muted} />
                    <Txt variant="small" numberOfLines={1} style={{ flexShrink: 1 }}>Hidden: {hiddenColours.join(', ')}</Txt>
                  </View>
                ) : null}
              </View>
              {narrow ? null : <CatalogToggle shown={!!p.showInCatalog} name={p.name} onPress={() => toggle(p)} style={styles.toggle} />}
              <View style={styles.right}>
                <Txt weight="semibold">{formatPeso(p.price)}</Txt>
                <Txt variant="small" weight={total ? undefined : 'bold'} color={total ? colors.muted : colors.accent}>{total ? `${total} in stock` : 'Sold out'}</Txt>
                {/* On a phone the eye sits under the price, so the product name keeps its room. */}
                {narrow ? <CatalogToggle shown={!!p.showInCatalog} name={p.name} compact onPress={() => toggle(p)} style={styles.toggleSmall} /> : null}
              </View>
            </Pressable>
          );
        }}
      />
      {switched ? (
        <UndoToast key={switched.at} onUndo={undo} onClose={() => setSwitched(null)}>
          <Txt color={colors.white} style={{ flexShrink: 1 }}>
            <Txt weight="bold" color={colors.white}>{switched.name}</Txt> {switched.on ? 'is in the catalog' : 'is hidden from the catalog'}
          </Txt>
        </UndoToast>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 40, maxWidth: 900, width: '100%', alignSelf: 'center' },
  top: { gap: 12, paddingBottom: 12 },
  head: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center' },
  search: { flex: 1, minWidth: 220, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: touch, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.pill },
  searchInput: { flex: 1, minHeight: touch - 2, fontFamily: fonts.regular, fontSize: 16, color: colors.ink, outlineStyle: 'none' } as never,
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.line, borderRadius: radius.sm },
  text: { flex: 1, minWidth: 0, gap: 2 },
  right: { alignItems: 'flex-end', gap: 2, minWidth: 76 },
  toggle: { width: 132 },
  toggleSmall: { marginTop: 4 },
  hiddenLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
