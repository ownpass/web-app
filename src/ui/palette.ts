import { html, type TemplateResult } from 'lit';
import type { OpCommandPalette } from '@ownpass/design-system';
import '@ownpass/design-system';
import { generatePassword } from '@ownpass/web-core/vault/display';
import { ALIASES } from '@ownpass/web-core/vault/typeHints';
import { totpCode } from '@ownpass/web-core/vault/totp';
import type { Item, Vault } from '@ownpass/web-core/vault/vault';
import { PROFILE_SECTIONS } from './accountPages';
import { copyText } from '@ownpass/web-core/ui/clipboard';
import { LightElement } from '@ownpass/web-core/ui/light';

interface Command {
    label: string;
    hint: string;
    text: string;
    run: () => void;
    item?: Item;
}

const inSentence = (label: string): string => (/^Wi-Fi/.test(label) ? label : label.toLowerCase());
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const SHORTCUT = mac ? '\u2318K' : 'Ctrl K';

/** Search items and run commands from the keyboard. Names and plain fields match, secrets never do. */
export class OpPalette extends LightElement {
    static properties = { vault: { attribute: false }, query: { state: true } };

    declare vault: Vault;
    declare query: string;
    onLock: () => void = () => {};
    onLogout: () => void = () => {};

    constructor() {
        super();
        this.query = '';
    }

    private get palette(): OpCommandPalette {
        return this.querySelector('op-command-palette') as OpCommandPalette;
    }

    get isOpen(): boolean {
        return this.palette?.isOpen === true;
    }

    toggle(): void {
        if (!this.isOpen && document.querySelector('op-dialog[open]')) return;
        this.palette.toggle();
    }

    private go(hash: string): void {
        location.hash = `#/${hash}`;
    }

    private commands(searching: boolean): Command[] {
        const types = this.vault.types;
        const typeOf = (item: Item) => types.find((t) => t.id === item.type);
        const items = [...this.vault.items.values()].sort((a, b) => a.name.localeCompare(b.name));
        const list: Command[] = items.map((item) => {
            const type = typeOf(item);
            const keywords = [type?.label ?? item.type, ...(type?.fields ?? []).filter((f) => !f.secret).map((f) => item.fields[f.name] ?? '')].join(' ');

            return { label: item.name, hint: type?.label ?? item.type, text: `${item.name} ${keywords}`.toLowerCase(), run: () => this.go(`items/${item.id}`), item };
        });
        if (searching) {
            for (const item of items) {
                for (const f of typeOf(item)?.fields ?? []) {
                    if (!item.fields[f.name] || !(f.primary || f.copy || f.otp)) continue;
                    const label = `Copy ${f.label.toLowerCase()} of ${item.name}`;
                    list.push({ label, hint: 'Copy', text: label.toLowerCase(), run: () => void this.copyField(item, f.name, f.label) });
                }
            }
        }
        const extra: Command[] = types.map((t) => ({ label: `Add ${inSentence(t.label)}`, hint: 'New', text: `add ${t.label} ${(ALIASES[t.id] ?? []).join(' ')} create item`.toLowerCase(), run: () => this.go(`new/${t.id}`) }));
        if (this.vault.isAdmin) extra.push({ label: 'New item type', hint: 'New', text: 'new item type add schema', run: () => this.go('types/new') });
        extra.push({ label: 'New group', hint: 'New', text: 'new group add create share family', run: () => this.go('groups/new') });
        for (const group of [...this.vault.groups.values()].filter((g) => g.ownerId === this.vault.accountId)) {
            extra.push({ label: `Change group ${group.name}`, hint: 'Group', text: `change group ${group.name} members share`.toLowerCase(), run: () => this.go(`groups/${group.id}`) });
        }
        extra.push({ label: 'Generate a password and copy it', hint: 'Action', text: 'generate a password and copy it', run: () => void copyText(generatePassword({ length: 20, lowercase: true, uppercase: true, digits: true, symbols: true }), 'New password') });
        const pages: [string, string, boolean][] = [['items', 'Items', true], ['generator', 'Generator', true], ['groups', 'Groups', true], ['devices', 'Devices', true], ['profile', 'Profile', true],
            ...Object.entries(PROFILE_SECTIONS).filter(([id]) => id !== 'details').map(([id, label]): [string, string, boolean] => [`profile/${id}`, label, true]),
            ['types', 'Item types', this.vault.isAdmin], ['applications', 'Applications', this.vault.isAdmin], ['accounts', 'Accounts', this.vault.isAdmin]];
        for (const [route, label, allowed] of pages) if (allowed) extra.push({ label: `Go to ${label.toLowerCase()}`, hint: 'Page', text: `go to ${label}`.toLowerCase(), run: () => this.go(route) });
        extra.push({ label: 'Lock', hint: 'Action', text: 'lock', run: () => this.onLock() }, { label: 'Log out', hint: 'Action', text: 'log out', run: () => this.onLogout() });

        return searching ? [...list, ...extra] : [...extra, ...list];
    }

    private async copyField(item: Item, name: string, label: string): Promise<void> {
        const value = item.fields[name] ?? '';
        const field = this.vault.types.find((t) => t.id === item.type)?.fields.find((f) => f.name === name);
        const text = field?.otp ? (await totpCode(value, Date.now()))?.code : value;
        if (text) await copyText(text, label);
    }

    private results(): Command[] {
        const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);

        return this.commands(words.length > 0).filter((c) => words.every((w) => c.text.includes(w)));
    }

    private run(index: number, copyInstead: boolean): void {
        const chosen = this.results()[index];
        if (!chosen) return;
        if (copyInstead && chosen.item) {
            const main = this.vault.types.find((t) => t.id === chosen.item?.type)?.fields.find((f) => f.primary);
            if (main) void this.copyField(chosen.item, main.name, main.label);
        } else {
            chosen.run();
        }
    }

    protected render(): TemplateResult {
        const results = this.vault ? this.results().slice(0, 50) : [];

        return html`<op-command-palette .commands=${results.map((c) => ({ label: c.label, hint: c.hint }))} empty="Nothing matches. Try a name, a website or an action such as add."
            keys=${`Enter runs the command. ${SHORTCUT.replace('K', 'Enter')} copies the main field of an item. Escape closes.`}
            @op-query=${(e: CustomEvent<{ value: string }>) => { this.query = e.detail.value; }}
            @op-run=${(e: CustomEvent<{ index: number; alt: boolean }>) => this.run(e.detail.index, e.detail.alt)}></op-command-palette>`;
    }
}

customElements.define('op-palette', OpPalette);
