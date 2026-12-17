// Client paging state of the admin catalog lists: the cursor stack is only valid for the filter scope
// it was built in. Any other scope (search, status, category, family, stock, view) starts at page 1,
// including returning to an earlier scope (A -> B -> A must not restore A's old page).
export interface CatalogPaging { scope: string; cursor?: string; history: (string | undefined)[] }
export const pagingFor = (paging: CatalogPaging, scope: string): CatalogPaging => (paging.scope === scope ? paging : { scope, history: [] });
