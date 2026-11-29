import { useParams } from 'react-router-dom';
import { useCrumbs } from '@/app/shell/crumbs';
import { ScreenView } from '@/engine/ScreenView';
import { indexScreen } from './searchView';
import { useSearch } from './useSearch';

/** One search index (route /search-indexes/:indexId): definition, fields, try a search, builds, use in agents. */
export default function SearchIndexPage() {
  const { indexId = '' } = useParams();
  const c = useSearch(indexId);
  const i = c.st?.indexes.find((x) => x.id === indexId);
  useCrumbs([i?.name ?? 'Index']);
  return <ScreenView model={indexScreen(c, indexId)} />;
}
