// Pure, offline naming preview - a port of the web NamingForm's `previewFor`
// (apps/web/src/app/(app)/settings/naming/NamingForm.tsx). It maps a naming key
// to the engine's template "kind", validates, then renders against the shared
// per-content-type sample (`namingSampleFor`, e.g. Chainsaw Man .cbz for manga,
// Project Hail Mary .m4b for audiobooks) so it matches the web preview.
import {
  render,
  validateTemplate,
  namingSampleFor,
  type NamingContext,
  type NamingKey,
  type TemplateContentType,
} from '@bookkeeprr/logic';
import type { ContentType } from '@bookkeeprr/types/pure';

// NamingKey → engine template-kind. Copied verbatim from the web form so the
// validation rules (forbidden tokens per kind) line up.
const CONTENT_TYPE: Record<NamingKey, TemplateContentType> = {
  series_folder: 'folder',
  volume_subfolder: 'folder',
  volume: 'volume',
  chapter: 'chapter',
  batch: 'batch',
};

// Each kind only renders the one target token it is allowed to use.
function narrowTarget(key: NamingKey, t: NamingContext['target']): NamingContext['target'] {
  if (key === 'volume') return t.volume === undefined ? {} : { volume: t.volume };
  if (key === 'chapter') return t.chapter === undefined ? {} : { chapter: t.chapter };
  if (key === 'batch') return t.chapterRange === undefined ? {} : { chapterRange: t.chapterRange };
  return {};
}

export type PreviewResult = { ok: true; preview: string } | { ok: false; error: string };

// `opts.ungrouped` renders the sample as a series at the library root (empty
// `{group_path}`), like the web form's ungrouped line.
export function previewFor(
  key: NamingKey,
  template: string,
  contentType: ContentType,
  opts: { ungrouped?: boolean } = {},
): PreviewResult {
  const v = validateTemplate(template, CONTENT_TYPE[key]);
  if (!v.ok) return { ok: false, error: v.error };
  try {
    const sample = namingSampleFor(contentType, opts);
    const ctx: NamingContext = {
      ...sample,
      target: narrowTarget(key, sample.target),
    };
    return { ok: true, preview: render(template, ctx) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
