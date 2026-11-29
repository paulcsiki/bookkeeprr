# Library view and groups

## What it is

The Library page (`/library`) shows every series in the instance as a cover grid or a list, with a content-type filter, reading/monitoring/health facets, sorting, a continue-reading shelf and folder-like **library groups**. Groups are a user-defined tree (for example `Fiction / Sci-Fi`) used to organize series; a group path can also feed the `{group_path}` naming token so the on-disk layout mirrors the tree.

## User flow (web)

- `/library` (`apps/web/src/app/(app)/library/page.tsx`) is a server component. It resolves the signed-in user from the session cookie (redirects to `/login?next=/library` otherwise) and loads, in one pass: all series, acquisition counts, disk sizes, primary file formats, the user's read state per series, health per series, the image-cache setting, collections (book series) and memberships, the continue-reading items and the group tree. Everything is handed to the client `LibraryView`.
- `?type=manga|comic|light_novel|ebook|audiobook` preselects the content-type filter (`all` otherwise).
- Control bar (`LibraryControlBar`): grid/list toggle and sort (persisted in localStorage as `bookkeeprr.library.view` and `bookkeeprr.library.sort`), content-type filter, a funnel menu with reading (unread/reading/finished), monitoring and health (complete/missing/downloading/error) facets, and a text search. In grid view a status legend explains the publication-status dot on each card (Releasing, Hiatus, Cancelled).
- Sort keys: Recently added (default), Oldest, Title A-Z, Title Z-A, Media type.
- Browse mode: with no filter, facet or search active, the grid shows the current group's subgroups as folder cards plus its direct member series, with breadcrumbs. Any non-default filter, facet or search switches to a flat view across all groups, each match tagged with its group path. The list view is always flat.
- Collections: series that belong to a book series (collection) collapse into one collection card in the grid; search also matches collection names.
- The continue-reading shelf appears at the library root in grid view.
- Select mode (admins, grid view): the **Select** button puts cards into checkbox mode for converting standalone titles into a collection. Only ebook and audiobook titles that are not already in a collection can be picked, and once one is picked only its content type stays selectable. A floating bar shows the count with **Convert to collection** (opens the collection wizard) and **Cancel**. There is no select-all and no other bulk action.
- Admins additionally get: move series between groups (drag and drop / move action), create/rename/move/delete groups, the **Import** entry to `/library/import` and **Rename all** (see [Naming and rename](naming-and-rename.md)).

## How it works

- Page data: `apps/web/src/app/(app)/library/page.tsx`; series aggregates in `apps/web/src/server/db/series.ts` (`listAllSeries`, `getAcquisitionCounts`, `getSeriesDiskSizes`, `getSeriesPrimaryFormats`, `getSeriesHealth`); read state from `apps/web/src/server/db/reading-progress.ts:getSeriesReadStates`.
- Client filtering/sorting: `apps/web/src/app/(app)/library/LibraryView.tsx` (filter + sort pipeline in memory; there is no server pagination), collapse logic in `apps/web/src/app/(app)/library/collapse.ts`, group helpers in `apps/web/src/components/library/groups/lib.ts` (`childrenOf`, `crumbChain`, `flatModeActive`, `seriesUnderGroup`).
- Folder cards fan up to 3 member covers (recursive, in library order). The covers are derived client-side from the series list (there is no preview endpoint).
- Groups DAL: `apps/web/src/server/db/library-groups.ts` (`listGroups`, `groupCounts`, `groupPath`, `createGroup`, `renameGroup`, `reparentGroup`, `deleteGroupRecursive`).
- Group API:
  - `GET /api/library/groups` - any signed-in user. Every group with its display path (`A / B`), recursive `seriesCount` and direct `subgroupCount`.
  - `POST /api/library/groups` - admin. 201 with the row; 409 on a sibling name conflict; 422 for an unknown parent.
  - `PATCH /api/library/groups/{id}` - admin. Reparent first (cycle and parent checks against the stable tree), then rename (sibling check in the new location). 409 conflict, 422 cycle/unknown.
  - `DELETE /api/library/groups/{id}` - admin. Recursive: deletes the group, every subgroup and every member series record through the normal series-delete path (volumes, files rows, downloads cascade). Files on disk are not touched.
- Global search palette lookup over owned content: `GET /api/library/search?q=&limit=` (`apps/web/src/app/api/library/search/route.ts`) matches series titles, alternate titles and author, collections and groups. Any credential works; the system API key gets no per-user progress.
- `GET /api/library/summary` - mobile Bearer only (and in-process MCP calls): total series, monitored series, and an approximate "missing" count (monitored series with `total_volumes` set and fewer volume-level files than that).

## Data

- `series` (incl. `group_id`, `monitoring`, `status`, `added_at`), `library_groups` (`id`, `name`, `parent_id`), `library_files`, `reading_progress`, `book_series` + memberships.
- Settings read: `library.imageCache` (cover URLs go through `/api/img` when enabled, see [Images](images.md)).

## Content-type differences

- The content-type filter and pills use the fixed content-type accents. Collections (book series) only exist for book-like types.
- "Primary format" per series is computed from its files, so a light novel delivered as CBZ shows as an archive format.

## Edge cases and invariants

- Group names are unique among siblings; reparenting cannot create a cycle.
- Deleting a group deletes its series records (not files). Moving or renaming a group, or moving a series into another group, changes the `{group_path}` naming token but never moves files by itself: the response carries `misplacedFiles` (how many tracked files a rename would now move) and the web shows a "Rename files" toast that opens the rename preview (Rename all for a group, the series' rename for a series move). Nothing moves until the preview is confirmed.
- Members (role `user`) see the full library but cannot change groups or move series.
- Filters, facets and search always flatten the view; folder cards only appear in browse mode.

## Related

- [Naming and rename](naming-and-rename.md), [Importing existing files](importing-existing-files.md), [Images](images.md)
- API reference: [docs/api.md - Library](../../api.md#library)
