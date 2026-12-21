import { describe, expect, it } from 'vitest';
import { accountMenu, accountPath } from '../src/ui/accountPages';

const paths = (admin: boolean) => accountMenu(admin).flatMap((group) => group.pages.map((p) => p.path));

describe('accountMenu', () => {
    it('leaves the administration out for a normal user', () => {
        const found = paths(false);

        expect(found).not.toContain('accounts');
    });

    it('has an entry that matches the route of every page it links to', () => {
        const all = paths(true);

        const matched = all.map((path) => accountPath(path.split('/')[0]!, path.split('/')[1]));

        expect(matched).toEqual(all);
    });
});

describe('accountPath', () => {
    it.each([
        ['profile', 'nonsense', 'profile'],
        ['invite', undefined, 'accounts'],
        ['groups', 'some-group-id', 'groups'],
        ['items', undefined, null],
    ])('maps %s/%s to %s', (page, id, expected) => {
        const found = accountPath(page, id);

        expect(found).toBe(expected);
    });
});
