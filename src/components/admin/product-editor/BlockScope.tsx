"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Link2, PencilLine, Undo2, Download } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { OverviewContent } from "@/components/product/OverviewContent";
import { previewSafeHtml } from "@/lib/admin/preview-html";
import type { ProductVariant } from "@/lib/cms/types";
import { ImportContentDialog } from "./ImportContentDialog";
import { VariantSwitcher, variantDisplayName } from "./VariantSwitcher";
import {
  BLOCK_LABELS,
  activeTarget,
  blockHasContent,
  blockState,
  findVariant,
  groupsOf,
  makeCustom,
  mainBlockHasContent,
  shownContent,
  resetToMain,
  type BlockState,
  type ContentBlock,
  type ShownContent,
} from "./variant-content-state";
import type { ProductEditorState } from "./useProductEditorState";

export interface BlockScopeState {
  /** The selected variant id; null = main model. */
  targetId: string | null;
  variant: ProductVariant | null;
  state: BlockState;
  /** Main model or a Custom block: the editor is shown; otherwise a read-only preview with "Edit as custom". */
  editable: boolean;
  /** What the selection shows for every block (storefront rules). */
  shown: ShownContent;
  /** Changes when the edited content is swapped (target or Custom/Linked/main), to remount editors that read their value once. */
  scopeKey: string;
}

/**
 * The shared header of the Overview, Specs and In the box tabs: the variant switcher, the source bar (Main / Linked / Custom
 * with Use main model, Make custom and Import from…) and, when the block is not editable for the selection, a read-only
 * preview. Children render the editor for the main model or a Custom block.
 */
export function BlockScope({ editor, block, children }: { editor: ProductEditorState; block: ContentBlock; children: (scope: BlockScopeState) => ReactNode }) {
  const { form, update, contentTarget, setContentTarget } = editor;
  const [importOpen, setImportOpen] = useState(false);
  const targetId = activeTarget(form, contentTarget);
  const variant = findVariant(form, targetId);
  const state: BlockState = variant ? blockState(variant, block) : { kind: "main" };
  const shown = shownContent(form, targetId);
  const label = BLOCK_LABELS[block];
  const name = variant ? variantDisplayName(form.options, variant) : "the main model";
  const scope: BlockScopeState = { targetId, variant, state, editable: !variant || state.kind === "custom", shown, scopeKey: `${targetId ?? "main"}:${variant ? state.kind : "main"}` };

  const note = (item: ProductVariant) => {
    const kind = blockState(item, block);
    return kind.kind === "custom" ? "custom" : kind.kind === "linked" ? "linked" : kind.missing ? "link lost" : "";
  };
  const useMain = () => {
    if (!variant) return;
    const loses = state.kind === "custom" ? "Its own text will be deleted when you save." : "The link will be removed.";
    if (state.kind !== "main" && !window.confirm(`Use the main model's ${label.toLowerCase()} for ${name}? ${loses}`)) return;
    update((previous) => resetToMain(previous, variant.id, block));
  };
  const toCustom = (start: "shown" | "blank") => { if (variant) update((previous) => makeCustom(previous, variant.id, block, start)); };

  return (
    <div className="space-y-4">
      {form.variants.length > 0 && (
        <div className="space-y-3 border border-[#d9d9d9] bg-white p-3">
          <VariantSwitcher options={form.options} variants={form.variants} value={targetId} onChange={setContentTarget} note={note} />
          {variant ? (
            <SourceBar
              block={block}
              state={state}
              name={name}
              mainEmpty={!mainBlockHasContent(form, block)}
              onUseMain={useMain}
              onMakeCustom={() => toCustom("shown")}
              onBlank={() => toCustom("blank")}
              onImport={() => setImportOpen(true)}
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#333]">
              <p>Editing the <strong>main model</strong>. Variants without their own {label.toLowerCase()} show this text.</p>
              <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Import from…</Button>
            </div>
          )}
        </div>
      )}
      {form.variants.length === 0 && (
        <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setImportOpen(true)}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Import from…</Button></div>
      )}
      {scope.editable ? children(scope) : (
        <ReadOnlyBlock block={block} content={shown} state={state} onEdit={() => toCustom("shown")} />
      )}
      <ImportContentDialog open={importOpen} onClose={() => setImportOpen(false)} editor={editor} block={block} targetId={targetId} />
    </div>
  );
}

function SourceBar({ block, state, name, mainEmpty, onUseMain, onMakeCustom, onBlank, onImport }: {
  block: ContentBlock; state: BlockState; name: string; mainEmpty: boolean;
  onUseMain: () => void; onMakeCustom: () => void; onBlank: () => void; onImport: () => void;
}) {
  const label = BLOCK_LABELS[block];
  const link = state.link;
  return (
    <div className="space-y-2 border-t border-[#e5e5e5] pt-3" data-source-bar={state.kind}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-[13px] text-black" aria-live="polite">
          <span className="font-bold">Source: </span>
          {state.kind === "main" && !state.missing && <>Main model{mainEmpty ? " (it has no text yet)" : ""}</>}
          {state.kind === "main" && state.missing && <>Main model (the linked variant was removed)</>}
          {state.kind === "custom" && <>Custom — written for {name}</>}
          {state.kind === "linked" && link && (
            <><Link2 className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />Linked to <strong>{link.title || link.sku}</strong> · {link.sku} · {link.productName}</>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {state.kind !== "custom" && <Button size="sm" variant="secondary" onClick={onMakeCustom}><PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> Make custom</Button>}
          {state.kind !== "main" && <Button size="sm" variant="outline" onClick={onUseMain}><Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Use main model</Button>}
          <Button size="sm" variant="outline" onClick={onImport}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Import from…</Button>
        </div>
      </div>
      {state.missing && (
        <p role="alert" className="flex items-start gap-2 bg-[#fff8db] px-3 py-2 text-[12px] text-[#5c4300]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>The variant this {label.toLowerCase()} followed was deleted, so the main model&apos;s text is shown. Make it custom, import again, or keep the main model.</span>
        </p>
      )}
      {state.kind === "main" && !state.missing && (
        <p className="text-[12px] text-[#666]">This variant has no {label.toLowerCase()} of its own. Make it custom, or import from another model to copy or follow its text.</p>
      )}
      {state.kind === "custom" && (
        <p className="text-[12px] text-[#666]">Changes here affect only {name}. <button type="button" className="underline hover:text-black" onClick={onBlank}>Start from blank</button></p>
      )}
    </div>
  );
}

function ReadOnlyBlock({ block, content, state, onEdit }: { block: ContentBlock; content: ShownContent; state: BlockState; onEdit: () => void }) {
  const overview = useMemo(() => previewSafeHtml(content.overviewHtml), [content.overviewHtml]);
  const groups = groupsOf(content).filter((group) => group.items.length);
  const empty = !blockHasContent(content, block);
  return (
    <div className="border border-dashed border-[#bfbfbf] bg-[#fafafa] p-4" data-readonly-block={block}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#595959]">
          {state.kind === "linked" ? "Linked — follows its source (read only)" : "Same as main model (read only)"}
        </p>
        <Button size="sm" variant="primary" onClick={onEdit}><PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> Edit as custom</Button>
      </div>
      {empty ? (
        <p className="text-[13px] text-[#666]">There is no {BLOCK_LABELS[block].toLowerCase()} text to show yet.</p>
      ) : block === "overview" ? (
        <OverviewContent html={overview} />
      ) : block === "specs" ? (
        <div className="space-y-4">
          {groups.map((group, index) => (
            <div key={index}>
              {group.title && <h4 className="mb-1 text-[13px] font-bold text-black">{group.title}</h4>}
              <dl className="divide-y divide-[#eee] border border-[#e5e5e5] bg-white text-[13px]">
                {group.items.map((item, row) => (
                  <div key={row} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-1.5"><dt className="font-medium">{item.label}</dt><dd>{item.value}</dd></div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-[13px]">{content.inTheBox.map((item, index) => <li key={index}>{item}</li>)}</ul>
      )}
    </div>
  );
}
