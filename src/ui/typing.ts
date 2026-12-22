/**
 * Whether a key press lands in a field. The fields of the design system hold their input in a shadow root, where the
 * target of the event is the component, so this looks at where the event started.
 */
export function isTyping(event: Event): boolean {
    const origin = event.composedPath()[0] as (Element & { isContentEditable?: boolean }) | undefined;

    return origin?.matches?.('input, textarea, select') === true || origin?.isContentEditable === true;
}
