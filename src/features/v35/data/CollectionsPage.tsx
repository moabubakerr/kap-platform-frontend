import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { collectionsScreen } from './build';
import { collectionForm, liveCollectionsScreen } from './liveBuild';
import { DataScreen, NoBusinessData, useDataHub } from './useDataHub';

/**
 * Business Data Hub · Collections (route /collections). Live tenant: collections from KAP.
 * ?create=1&connector=<data source> opens the create form for that data source (from its page).
 */
export default function CollectionsPage() {
  const h = useDataHub();
  const [params, setParams] = useSearchParams();
  const ready = !!h?.live?.cache.loaded && h.acc.canData;
  React.useEffect(() => {
    if (!ready || params.get('create') !== '1') return;
    collectionForm(h!, null, { connector: params.get('connector') ?? undefined });
    setParams({}, { replace: true });
    // open once per link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, params]);
  if (!h) return <NoBusinessData title="Collections" />;
  return <DataScreen live={h.status} what="collections" model={h.live ? liveCollectionsScreen(h) : collectionsScreen(h)} />;
}
