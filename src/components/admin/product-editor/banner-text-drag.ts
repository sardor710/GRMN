// Owner 2026-12-12: move the text on a banner picture anywhere on the picture, like a text box in a slide deck.
// A small ✥ handle appears on the text block when the pointer is over the banner (OverviewEditor.module.css); drag
// it and the block follows the pointer inside the picture. The position is stored on the block as the class
// `ov-free` plus inline `left`/`top` percentages of the banner (the sanitizer keeps exactly that, see
// bannerTextPosition), so the storefront draws it with plain CSS. Double-click the handle to go back to the
// alignment presets. On phones the storefront keeps its own layout, so a dragged position only affects desktop.
import { Plugin, type Editor, type ModelElement, type ModelNode, type ViewElement } from "ckeditor5";
import { BANNER_TEXT_FREE_CLASS } from "@/lib/overview/allowlist";
import { clampPosition, HANDLE, handleOrigin, MOVE_THRESHOLD } from "./banner-text-position";

interface DivAttributes { classes?: string[]; styles?: Record<string, string>; attributes?: Record<string, string> }

/** The text block's visible content box in page pixels (the block itself spans the picture until it is moved). */
function contentRect(box: HTMLElement): DOMRect {
  const parts = [...box.children].map((child) => child.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  if (!parts.length) return box.getBoundingClientRect();
  const left = Math.min(...parts.map((r) => r.left)), top = Math.min(...parts.map((r) => r.top));
  const right = Math.max(...parts.map((r) => r.right)), bottom = Math.max(...parts.map((r) => r.bottom));
  return new DOMRect(left, top, right - left, bottom - top);
}

/**
 * garmin.com imports push the headline down with a run of <br> at the start of the heading (the text sits in a block
 * that spans the picture). They are positioning spacers, so a dragged block drops them: the words then start at the
 * block's own corner and "top" means where the words are.
 */
function leadingBreaks(box: HTMLElement): HTMLElement[] {
  const heading = box.firstElementChild;
  const found: HTMLElement[] = [];
  if (!heading) return found;
  for (const node of heading.childNodes) {
    if (node instanceof HTMLElement && node.tagName === "BR") found.push(node);
    else if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) continue;
    else break;
  }
  return found;
}

/** Where the first word of the block is on screen (after the spacer breaks), or the content box when there is no text. */
function firstTextRect(box: HTMLElement): DOMRect {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0) return rect;
  }
  return contentRect(box);
}

export class BannerTextDrag extends Plugin {
  static get pluginName() { return "BannerTextDrag" as const; }

  init() {
    this.editor.once("ready", () => {
      const root = this.editor.editing.view.getDomRoot();
      if (root) this.attach(this.editor, root);
    });
  }

  private attach(editor: Editor, root: HTMLElement) {
    const modelOf = (box: HTMLElement): ModelElement | null => {
      const view = editor.editing.view.domConverter.mapDomToView(box);
      const model = view && editor.editing.mapper.toModelElement(view as ViewElement);
      return model && model.is("element") ? model : null;
    };
    const write = (box: HTMLElement, position: { left: number; top: number } | null, spacerBreaks = 0) => {
      const model = modelOf(box);
      if (!model) return;
      editor.model.change((writer) => {
        const current = (model.getAttribute("htmlDivAttributes") ?? {}) as DivAttributes;
        const classes = (current.classes ?? []).filter((name) => name !== BANNER_TEXT_FREE_CLASS);
        const styles = { ...(current.styles ?? {}) };
        delete styles.left;
        delete styles.top;
        if (position) {
          classes.push(BANNER_TEXT_FREE_CLASS);
          styles.left = `${position.left}%`;
          styles.top = `${position.top}%`;
        }
        writer.setAttribute("htmlDivAttributes", { ...current, classes, styles }, model);
        // The heading's leading line breaks only pushed the text down; a placed block does not need them.
        const heading = model.getChild(0);
        if (position && spacerBreaks > 0 && heading && heading.is("element")) {
          const leading: ModelNode[] = [];
          for (const child of heading.getChildren()) { if (child.is("element", "softBreak")) leading.push(child); else break; }
          leading.forEach((node) => writer.remove(node));
        }
      });
    };
    const onHandle = (box: HTMLElement, event: PointerEvent) => {
      const rect = box.getBoundingClientRect(), origin = handleOrigin(box.classList.contains(BANNER_TEXT_FREE_CLASS));
      const x = event.clientX - rect.left - origin.x, y = event.clientY - rect.top - origin.y;
      return x >= 0 && x <= HANDLE && y >= 0 && y <= HANDLE;
    };

    root.addEventListener("pointerdown", (event: PointerEvent) => {
      const box = (event.target as HTMLElement | null)?.closest<HTMLElement>(".ov-banner-text");
      const banner = box?.closest<HTMLElement>(".ov-banner");
      if (!box || !banner || event.button !== 0 || event.target !== box || !onHandle(box, event)) return;
      event.preventDefault();
      event.stopPropagation();
      const bannerRect = banner.getBoundingClientRect(), spacers = leadingBreaks(box);
      let start: DOMRect | null = null, size = { width: 0, height: 0 };
      let moved = false;
      box.setPointerCapture(event.pointerId);
      const place = (clientX: number, clientY: number) =>
        clampPosition(start!.left + (clientX - event.clientX), start!.top + (clientY - event.clientY), bannerRect, size);
      const move = (next: PointerEvent) => {
        if (!moved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < MOVE_THRESHOLD) return;
        if (!moved) {
          // First movement: the words stay where they are, then follow the pointer.
          start = firstTextRect(box);
          spacers.forEach((br) => { br.style.display = "none"; });
          box.classList.add(BANNER_TEXT_FREE_CLASS, "ov-dragging");
          box.style.left = `${((start.left - bannerRect.left) / bannerRect.width) * 100}%`;
          box.style.top = `${((start.top - bannerRect.top) / bannerRect.height) * 100}%`;
          const content = contentRect(box);
          size = { width: content.width, height: content.height };
          moved = true;
        }
        const position = place(next.clientX, next.clientY);
        box.style.left = `${position.left}%`;
        box.style.top = `${position.top}%`;
      };
      const finish = (end: PointerEvent) => {
        box.removeEventListener("pointermove", move);
        box.removeEventListener("pointerup", finish);
        box.removeEventListener("pointercancel", finish);
        box.releasePointerCapture?.(end.pointerId);
        box.classList.remove("ov-dragging");
        if (!moved) return;
        if (end.type === "pointerup") write(box, place(end.clientX, end.clientY), spacers.length);
        else {
          spacers.forEach((br) => { br.style.display = ""; });
          box.classList.remove(BANNER_TEXT_FREE_CLASS);
          box.style.left = "";
          box.style.top = "";
        }
      };
      box.addEventListener("pointermove", move);
      box.addEventListener("pointerup", finish);
      box.addEventListener("pointercancel", finish);
    });

    // Double-click the handle: back to the alignment presets.
    root.addEventListener("dblclick", (event: MouseEvent) => {
      const box = (event.target as HTMLElement | null)?.closest<HTMLElement>(".ov-banner-text");
      if (!box || event.target !== box || !box.classList.contains(BANNER_TEXT_FREE_CLASS)) return;
      const rect = box.getBoundingClientRect(), origin = handleOrigin(true);
      const x = event.clientX - rect.left - origin.x, y = event.clientY - rect.top - origin.y;
      if (x < 0 || x > HANDLE || y < 0 || y > HANDLE) return;
      event.preventDefault();
      write(box, null);
    });
  }
}
