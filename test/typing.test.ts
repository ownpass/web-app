import { describe, expect, it } from 'vitest';
import { isTyping } from '../src/ui/typing';

/** A key press as the document sees it: `path` starts where the key was pressed. */
const press = (...path: string[]): Event => ({
    target: element(path.at(-1) as string),
    composedPath: () => path.map(element),
}) as unknown as Event;

const element = (tag: string) => ({ matches: (selector: string) => selector.split(', ').includes(tag) });

describe('isTyping', () => {
    it('sees a field inside a component', () => {
        const event = press('input', 'op-input');

        const typing = isTyping(event);

        expect(typing).toBe(true);
    });

    it('does not take a button for a field', () => {
        const event = press('button', 'op-button');

        const typing = isTyping(event);

        expect(typing).toBe(false);
    });
});
