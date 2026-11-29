import { useCrumbs } from '@/app/shell/crumbs';
import { ScreenView } from '@/engine/ScreenView';
import { indexesScreen } from './searchView';
import { useSearch } from './useSearch';

/** Business Data Hub · Search Indexes (route /search-indexes): live tenant, platform API. */
export default function SearchIndexesPage() {
  const c = useSearch();
  useCrumbs([]);
  if (!c.live) return <ScreenView model={{ head: { title: 'Search Indexes' }, sections: [{ callout: 'Search indexes are available on the live tenant (sandbox), where the platform API is connected.' }] }} />;
  return <ScreenView model={indexesScreen(c)} />;
}
