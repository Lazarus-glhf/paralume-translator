import { CANDIDATE_BLOCK_SELECTOR } from "./constants";
import type { ContentRuntimeState } from "./state";
import {
  CODE_ELEMENT_SELECTOR,
  isCodeBlockElement,
  isCompoundStructuralContainer,
  isContentVisibilityHidden,
  isTranslationEnabled,
} from "./text";

const EXCLUDED_ANCESTOR_SELECTOR = [
  "script",
  "style",
  "form",
  "button",
  "input",
  "textarea",
  "select",
  "option",
  "nav",
  "footer",
  "svg",
  "canvas",
].join(", ");

function isEditable(element: HTMLElement): boolean {
  for (
    let current: HTMLElement | null = element;
    current !== null;
    current = current.parentElement
  ) {
    const contentEditable = current.getAttribute("contenteditable");
    if (contentEditable !== null && contentEditable.toLowerCase() !== "false") {
      return true;
    }
  }

  return false;
}

function isHidden(element: HTMLElement): boolean {
  const view = element.ownerDocument.defaultView;

  for (
    let current: HTMLElement | null = element;
    current !== null;
    current = current.parentElement
  ) {
    if (current.hidden || current.getAttribute("aria-hidden") === "true") {
      return true;
    }

    const style = view?.getComputedStyle(current);
    if (
      style?.display === "none" ||
      style?.visibility === "hidden" ||
      style?.visibility === "collapse" ||
      // Hides the contents of the element itself and of every ancestor.
      isContentVisibilityHidden(style)
    ) {
      return true;
    }
  }

  return false;
}

function isRuntimeOwned(
  element: HTMLElement,
  state: ContentRuntimeState,
): boolean {
  for (
    let current: HTMLElement | null = element;
    current !== null;
    current = current.parentElement
  ) {
    if (state.ownedNodes.has(current)) {
      return true;
    }
  }

  return false;
}

function hasProcessedStructuralAncestor(
  element: HTMLElement,
  state: ContentRuntimeState,
): boolean {
  for (
    let current = element.parentElement;
    current !== null;
    current = current.parentElement
  ) {
    // Only a merged (non-compound) list item/cell owns its nested blocks.
    if (
      ["LI", "TD", "TH"].includes(current.tagName) &&
      state.sourceMarkers.has(current) &&
      !isCompoundStructuralContainer(current, state)
    ) {
      return true;
    }
  }

  return false;
}

export function isEligibleCandidate(
  element: Element,
  state: ContentRuntimeState,
): element is HTMLElement {
  if (
    !(element instanceof HTMLElement) ||
    !element.matches(CANDIDATE_BLOCK_SELECTOR) ||
    state.sourceMarkers.has(element) ||
    hasProcessedStructuralAncestor(element, state) ||
    isRuntimeOwned(element, state) ||
    element.closest(EXCLUDED_ANCESTOR_SELECTOR) !== null ||
    // Code blocks are never translated; a `pre` without code markup is
    // preformatted prose. Blocks nested in code or `pre` belong to it.
    (element.tagName === "PRE"
      ? isCodeBlockElement(element)
      : element.closest(`${CODE_ELEMENT_SELECTOR}, pre`) !== null) ||
    !isTranslationEnabled(element) ||
    isEditable(element) ||
    isHidden(element)
  ) {
    return false;
  }

  // Text is deliberately not read here. `iterateSegments` performs the
  // readable-text and meaningful-text checks as each viewport-ordered
  // candidate is consumed, so a fresh page can start yielding without first
  // walking every paragraph's subtree.
  return true;
}
