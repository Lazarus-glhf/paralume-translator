import type { SourceSegment } from "../shared/types";
import { invalidateSourceTranslation } from "./cleanup";
import { CANDIDATE_BLOCK_SELECTOR } from "./constants";
import { isEligibleCandidate } from "./eligibility";
import type { ContentRuntimeState } from "./state";
import {
  getCurrentSourceText,
  getReadableText,
  hasMeaningfulText,
  isCompoundStructuralContainer,
} from "./text";

export interface ExtractedSegment {
  element: HTMLElement;
  segment: SourceSegment;
}

function isStructuralContainer(element: HTMLElement): boolean {
  return ["LI", "TD", "TH"].includes(element.tagName);
}

function readingPriority(element: HTMLElement): number {
  const rect = element.getBoundingClientRect();
  const viewportHeight = element.ownerDocument.defaultView?.innerHeight ?? 0;
  if (rect.bottom >= 0 && rect.top <= viewportHeight) {
    return 0;
  }
  return rect.top > viewportHeight ? 1 : 2;
}

function getStableId(element: HTMLElement, state: ContentRuntimeState): string {
  const existing = state.segmentIds.get(element);
  if (existing !== undefined) {
    return existing;
  }

  state.nextSegmentNumber += 1;
  const id = `segment-${state.runtimeId}-${String(state.nextSegmentNumber)}`;
  state.segmentIds.set(element, id);
  return id;
}

function invalidateStaleSources(state: ContentRuntimeState): void {
  for (const [source, marker] of Array.from(state.sourceMarkers)) {
    if (
      !source.isConnected ||
      getCurrentSourceText(source, state) !== marker.sourceText
    ) {
      invalidateSourceTranslation(source, state);
    }
  }
}

// Yield viewport blocks as soon as they are encountered. Keep only element
// references for the two lower-priority groups; read their text on demand.
function* orderedCandidates(root: ParentNode): IterableIterator<HTMLElement> {
  const below: HTMLElement[] = [];
  const above: HTMLElement[] = [];
  for (const element of root.querySelectorAll(CANDIDATE_BLOCK_SELECTOR)) {
    if (!(element instanceof HTMLElement)) continue;
    const priority = readingPriority(element);
    if (priority === 0) yield element;
    else if (priority === 1) below.push(element);
    else above.push(element);
  }
  yield* below;
  yield* above;
}

function hasMergedStructuralAncestor(
  element: HTMLElement,
  root: ParentNode,
  state: ContentRuntimeState,
): boolean {
  for (
    let ancestor = element.parentElement;
    ancestor !== null && ancestor !== root;
    ancestor = ancestor.parentElement
  ) {
    if (
      isStructuralContainer(ancestor) &&
      isEligibleCandidate(ancestor, state) &&
      !isCompoundStructuralContainer(ancestor, state) &&
      hasMeaningfulText(getReadableText(ancestor, state))
    ) {
      return true;
    }
  }

  return false;
}

function invalidateNestedTranslations(
  owner: HTMLElement,
  state: ContentRuntimeState,
): void {
  for (const source of Array.from(state.sourceMarkers.keys())) {
    if (source !== owner && owner.contains(source)) {
      invalidateSourceTranslation(source, state);
    }
  }
}

/**
 * Visits extractable source blocks in viewport-priority order. Text is read
 * only when a candidate is reached, rather than while the candidate list is
 * assembled. The iterator is synchronous because DOM reads and stale-source
 * cleanup must remain ordered with the caller's rendering work.
 */
export function* iterateSegments(
  root: ParentNode,
  state: ContentRuntimeState,
): IterableIterator<ExtractedSegment> {
  invalidateStaleSources(state);

  for (const element of orderedCandidates(root)) {
    if (
      !root.contains(element) ||
      !isEligibleCandidate(element, state) ||
      hasMergedStructuralAncestor(element, root, state)
    )
      continue;
    const text = getReadableText(element, state);
    if (!hasMeaningfulText(text)) continue;

    if (
      isStructuralContainer(element) &&
      !isCompoundStructuralContainer(element, state)
    ) {
      // A merged list item/cell about to be translated now owns its nested
      // blocks. One that was compound before (for example until the page
      // removed a sibling block) may still have translations rendered for
      // nested blocks; drop them so text is not shown twice.
      invalidateNestedTranslations(element, state);
    }

    yield {
      element,
      segment: {
        id: getStableId(element, state),
        text,
      },
    };
  }
}

/** Compatibility wrapper for callers that need every segment at once. */
export function extractSegments(
  root: ParentNode,
  state: ContentRuntimeState,
): readonly ExtractedSegment[] {
  return Array.from(iterateSegments(root, state));
}
