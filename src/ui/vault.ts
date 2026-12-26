import { html, LitElement, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { ApiError } from '@ownpass/web-core/api/client';
import { daysUntil, expiryText, strength } from '@ownpass/web-core/vault/display';
import { safeUrl, typeById, type ItemField, type ItemType } from '@ownpass/web-core/vault/itemTypes';
import { parseTotp, totpCode } from '@ownpass/web-core/vault/totp';
import { api } from '@ownpass/web-core/ui/context';
import { itemInput, OTP_HINT } from '@ownpass/web-core/ui/itemInput';
import { matchType, POPULAR } from '@ownpass/web-core/vault/typeHints';
import { siteIcon } from '@ownpass/web-core/ui/siteIcon';
import { typeIcon } from '@ownpass/web-core/ui/typeIcons';
import { SiteIcons } from '@ownpass/web-core/vault/icons';
import type { Folders } from '@ownpass/web-core/vault/folders';
import type { GroupMeta, Groups, Pending, ReconcileReport } from '@ownpass/web-core/vault/groups';
import { PinChangedError, fingerprintOf, type PinState } from '@ownpass/web-core/vault/pins';
import type { Person, Sharing } from '@ownpass/web-core/vault/sharing';
import type { Item, Vault } from '@ownpass/web-core/vault/vault';
import { drawing } from '@ownpass/web-core/vault/barcode';
import { renderDrawing } from './barcode';
import { copyText } from '@ownpass/web-core/ui/clipboard';
import { confirmDialog } from './confirm';
import { toast } from '@ownpass/web-core/ui/toast';
import '@ownpass/design-system';
import './otp';
import { isTyping } from './typing';
import './palette';
import { SHORTCUT, type OpPalette } from './palette';
import { accountMenu, accountPath } from './accountPages';
import './accounts';
import './applications';
import './devices';
import '@ownpass/web-core/ui/generator';
import './groups';
import './emergency';
import { longDate } from '@ownpass/web-core/ui/common';
import type { Emergency, Grant } from '@ownpass/web-core/vault/emergency';
import './profile';
import './types';
import './folder';
import { folderIcon, folderOptions } from './folder';

const SHARED = '@shared';
/** A filter for one folder is this followed by its id. No item type has an @ in its id. */
const FOLDER = '@folder:';
const dots = '\u2022'.repeat(10);
const stateText: Record<PinState, string> = {
    new: 'New key',
    pinned: 'Key remembered, not verified',
    verified: 'Verified',
    changed: 'Key changed',
};


interface Route {
    page: 'items' | 'new' | 'edit' | 'share' | 'profile' | 'devices' | 'applications' | 'accounts' | 'invite' | 'types' | 'generator' | 'groups' | 'emergency' | 'folder';
    id?: string;
    extra?: string;
}

/** The signed in application: the list of items, one item, and the forms to add and change them. */
export class OpVault extends LitElement {
    static properties = {
        vault: { attribute: false }, sharing: { attribute: false }, people: { state: true }, ownFingerprint: { state: true }, blockedView: { state: true }, shareQuery: { state: true }, tick: { state: true }, route: { state: true }, filter: { state: true }, search: { state: true },
        revealed: { state: true }, notices: { state: true }, busy: { state: true }, formError: { state: true }, typeSearch: { state: true },
        groups: { attribute: false }, itemMeta: { state: true }, pending: { state: true },
        emergency: { attribute: false }, requests: { state: true }, folders: { attribute: false },
    };

    declare vault: Vault;
    /** Lives as long as this screen, which is gone after locking. */
    private icons = new SiteIcons(api);
    declare sharing: Sharing;
    declare people: { recipients: (Person & { access: 'view' | 'edit' })[]; results: Person[] };
    declare ownFingerprint: string;
    declare blockedView: { id: string; name: string; pinned: string; offered: string }[];
    declare shareQuery: string;
    declare tick: number;
    declare route: Route;
    declare filter: string;
    declare search: string;
    declare revealed: string;
    declare notices: string[];
    declare busy: boolean;
    declare formError: string;
    declare typeSearch: string;
    declare groups: Groups;
    declare emergency: Emergency;
    declare folders: Folders;
    /** Contacts who asked for access to this vault, or have it. */
    declare requests: Grant[];
    /** The groups of the item on screen, once decrypted. */
    declare itemMeta: (GroupMeta & { itemId: string }) | null;
    declare pending: Pending[];

    onLogout: () => void = () => {};
    onLock: () => void = () => {};
    private timer: number | undefined;

    constructor() {
        super();
        this.tick = 0;
        this.route = { page: 'items' };
        this.filter = '';
        this.search = '';
        this.revealed = '';
        this.notices = [];
        this.busy = false;
        this.formError = '';
        this.typeSearch = '';
        this.people = { recipients: [], results: [] };
        this.ownFingerprint = '';
        this.blockedView = [];
        this.shareQuery = '';
        this.itemMeta = null;
        this.pending = [];
        this.requests = [];
    }

    createRenderRoot(): this {
        return this;
    }

    connectedCallback(): void {
        super.connectedCallback();
        window.addEventListener('hashchange', this.onHash);
        document.addEventListener('click', this.closeMenus);
        this.onHash();
        void fingerprintOf(this.vault.publicKey).then((f) => { this.ownFingerprint = f; });
        void this.updateBlocked();
        void this.reconcile();
        // Other devices change things too: look again every minute and when the tab comes back.
        this.timer = window.setInterval(() => void this.refresh(), 60_000);
        window.addEventListener('focus', this.onFocus);
        window.addEventListener('ownpass-account', this.onAccount);
        window.addEventListener('ownpass-emergency', this.onEmergency);
        document.addEventListener('keydown', this.onKey);
        this.onEmergency();
    }

    disconnectedCallback(): void {
        window.removeEventListener('hashchange', this.onHash);
        window.removeEventListener('focus', this.onFocus);
        window.removeEventListener('ownpass-account', this.onAccount);
        window.removeEventListener('ownpass-emergency', this.onEmergency);
        document.removeEventListener('keydown', this.onKey);
        document.removeEventListener('click', this.closeMenus);
        window.clearInterval(this.timer);
        super.disconnectedCallback();
    }

    /** Ctrl K, or / outside a field, opens the command palette. */
    private onKey = (event: KeyboardEvent): void => {
        const chord = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
        if (chord || (event.key === '/' && !isTyping(event) && !event.ctrlKey && !event.metaKey)) {
            event.preventDefault();
            this.querySelector<OpPalette>('op-palette')?.toggle();
            return;
        }
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            this.moveInList(event, event.key === 'ArrowDown' ? 1 : -1);
        }
    };

    /** Up and down walk the item list. They leave fields, menus, the palette and other pages alone. */
    private moveInList(event: KeyboardEvent, step: 1 | -1): void {
        const target = event.target as Element;
        const free = target === document.body || target.closest('.list') !== null;
        if (this.route.page !== 'items' || !free || this.querySelector<OpPalette>('op-palette')?.isOpen) return;
        const links = [...this.querySelectorAll<HTMLAnchorElement>('.list a')];
        if (links.length === 0) return;
        const at = links.findIndex((a) => a === target || a.getAttribute('aria-current') === 'true');
        const next = links[at < 0 ? (step === 1 ? 0 : links.length - 1) : Math.min(links.length - 1, Math.max(0, at + step))];
        event.preventDefault();
        if (!next) return;
        next.focus();
        next.scrollIntoView({ block: 'nearest' });
        location.hash = next.getAttribute('href')?.slice(1) ?? '';
    }

    private onAccount = (): void => {
        // Website icons may have been turned on or off.
        this.icons = new SiteIcons(api);
        this.tick++;
    };

    private onFocus = (): void => { void this.refresh(); };

    /** A request has to be seen in time to refuse it. A server without emergency access has none. */
    private onEmergency = (): void => {
        void this.emergency.list().then(({ granted }) => { this.requests = granted.filter((g) => g.status !== 'ready'); }, () => undefined);
    };

    private onHash = (): void => {
        const [page, id, extra] = location.hash.replace(/^#\//, '').split('?')[0]?.split('/') ?? [];
        const known = ['new', 'edit', 'share', 'profile', 'devices', 'applications', 'accounts', 'invite', 'types', 'generator', 'groups', 'emergency', 'folder'];
        const admin = ['applications', 'accounts', 'invite', 'types'];
        const allowed = page !== undefined && known.includes(page) && (this.vault.isAdmin || !admin.includes(page));
        this.route = allowed ? { page: page as Route['page'], id, extra } : { page: 'items', id };
        this.shareQuery = '';
        void this.loadShare();
        void this.loadItemMeta();
        this.revealed = '';
        this.formError = '';
        this.typeSearch = '';
        window.scrollTo(0, 0);
    };

    /** A menu closes when something outside it is clicked or one of its actions is chosen. */
    private closeMenus = (event: Event): void => {
        for (const menu of this.querySelectorAll<HTMLDetailsElement>('details.menu[open]')) {
            if (!menu.contains(event.target as Node) || (event.target as Element).closest('.menu-list button, .menu-list a')) menu.open = false;
        }
    };

    async refresh(): Promise<void> {
        try {
            const report = await this.vault.sync();
            this.notices = [...report.warnings, ...report.unreadable.map(() => 'A record could not be read. It may have been changed in a way this version does not understand.')];
        } catch (e) {
            if (!(e instanceof ApiError)) this.notices = ['Could not reach the server. What you see may be out of date.'];
        }
        await this.folders.load().catch(() => undefined);
        void this.updateBlocked();
        this.onEmergency();
        await this.reconcile();
        this.tick++;
    }

    // ---- Groups

    /** Other devices may have changed a group: bring the shares of our items in line. */
    private async reconcile(): Promise<void> {
        try {
            this.applyReport(await this.groups.reconcile());
        } catch (e) {
            if (!(e instanceof ApiError)) this.notices = [...this.notices, 'Could not update the sharing of your groups.'];
        }
    }

    private applyReport(report: ReconcileReport): void {
        this.pending = report.pending;
        if (report.errors.length) this.notices = report.errors;
        void this.loadItemMeta();
        this.tick++;
    }

    private async loadItemMeta(): Promise<void> {
        const item = this.route.id ? this.vault.items.get(this.route.id) : undefined;
        if (!item || !this.mine(item)) {
            this.itemMeta = null;

            return;
        }
        try {
            this.itemMeta = { itemId: item.id, ...(await this.groups.meta(item)) };
        } catch {
            this.itemMeta = null;
        }
    }

    private async acceptPending(pending: Pending): Promise<void> {
        this.groups.accept(pending.groupId, pending.accountId);
        await this.reconcile();
    }

    private groupNames(ids: string[]): string[] {
        return this.groups.list().filter((g) => ids.includes(g.id)).map((g) => g.name);
    }

    /** Owners whose key changed: with both fingerprints, so the person can compare them out of band. */
    private async updateBlocked(): Promise<void> {
        this.blockedView = await Promise.all([...this.vault.blocked].map(async ([id, keys]) => ({
            id, name: this.sharing.nameOf(id) ?? 'Another account', pinned: await fingerprintOf(keys.pinned), offered: await fingerprintOf(keys.offered),
        })));
    }

    private async acceptOwnerKey(id: string): Promise<void> {
        const keys = this.vault.blocked.get(id);
        if (!keys) return;
        this.vault.pins.accept(id, keys.offered);
        await this.refreshAfterAccept();
    }

    private async refreshAfterAccept(): Promise<void> {
        try {
            const report = await this.vault.resync();
            this.notices = report.warnings;
        } catch {
            this.notices = ['Could not reach the server.'];
        }
        await this.updateBlocked();
        this.tick++;
    }

    // ---- Sharing

    private async loadShare(): Promise<void> {
        const item = this.route.page === 'share' && this.route.id ? this.vault.items.get(this.route.id) : undefined;
        if (!item) return;
        const recipients = await this.sharing.recipients(item);
        const already = new Set(recipients.map((r) => r.id));
        this.people = { recipients, results: (await this.sharing.search(this.shareQuery)).filter((p) => !already.has(p.id)) };
    }

    private async guarded(work: () => Promise<void>, done: string): Promise<void> {
        this.formError = '';
        try {
            await work();
            toast(done);
        } catch (e) {
            this.formError = e instanceof PinChangedError ? 'The key of this account changed. Compare fingerprints and accept the new key first.'
                : e instanceof ApiError && e.status === 412 ? 'Someone changed this item. Open it again and retry.' : e instanceof Error ? e.message : 'That did not work.';
        }
        await this.loadShare();
        await this.loadItemMeta();
        this.tick++;
    }

    private addShare(item: Item, person: Person, access: string): Promise<void> {
        return this.guarded(async () => { await this.sharing.share(item, person.id, access as 'view' | 'edit'); }, `Shared with ${person.name}`);
    }

    private changeAccess(item: Item, person: Person, access: string): Promise<void> {
        return this.guarded(() => this.sharing.setAccess(item, person.id, access as 'view' | 'edit'), 'Access changed');
    }

    private async stopSharing(item: Item, person: Person): Promise<void> {
        const ok = await confirmDialog(`Stop sharing with ${person.name}?`,
            `${person.name} can no longer open "${item.name}", and cannot read later changes. They may have kept a copy of what they already saw, and that cannot be undone.`, 'Stop sharing', true);
        if (ok) await this.guarded(async () => { await this.sharing.revoke(item, [person.id]); }, `Stopped sharing with ${person.name}`);
    }

    private verify(person: Person): Promise<void> {
        return this.guarded(async () => { this.vault.pins.verify(person.id); }, `${person.name} marked as verified`);
    }

    private acceptPersonKey(person: Person): Promise<void> {
        return this.guarded(async () => { this.vault.pins.accept(person.id, person.publicKey); }, 'New key accepted');
    }

    // ---- Reading the vault

    private get types(): ItemType[] {
        return [...this.vault.types].sort((a, b) => a.label.localeCompare(b.label));
    }

    /** Only the types that have an item in this vault. The "Add item" page still offers every type. */
    private usedTypes(): ItemType[] {
        const used = new Set([...this.vault.items.values()].map((i) => i.type));

        return this.types.filter((t) => used.has(t.id)).sort((a, b) => (a.plural ?? a.label).localeCompare(b.plural ?? b.label));
    }

    protected willUpdate(): void {
        // The last item of the filtered type is gone: the type left the sidebar, so show everything again.
        if (this.folderId !== null) {
            if (!this.folders.get(this.folderId)) this.filter = '';
        } else if (this.filter && this.filter !== SHARED && !this.usedTypes().some((t) => t.id === this.filter)) this.filter = '';
    }

    /** The folder on screen, null when the list is not one folder. */
    private get folderId(): string | null {
        return this.filter.startsWith(FOLDER) ? this.filter.slice(FOLDER.length) : null;
    }

    private openFolder(id: string | null): void {
        this.filter = id === null ? '' : FOLDER + id;
        this.revealed = '';
    }

    private async move(item: Item, folder: string | null): Promise<void> {
        try {
            await this.folders.place(item.id, folder);
            // The list follows the item, so it does not drop out of view.
            if (this.folderId !== null) this.openFolder(folder);
            toast(folder === null ? 'Item moved out of its folder' : `Item moved to ${this.folders.get(folder)?.name ?? 'the folder'}`);
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not move the item');
        }
        this.tick++;
    }

    private typeOf(item: Item): ItemType {
        return typeById(this.vault.types, item.type) ?? { id: item.type, label: item.type, fields: Object.keys(item.fields).map((name) => ({ name, label: name })) };
    }

    private mine(item: Item): boolean {
        return item.ownerId === this.vault.accountId;
    }

    private canEdit(item: Item): boolean {
        return item.access !== 'view';
    }

    private subtitle(item: Item): string {
        const type = this.typeOf(item);

        return (type.subtitle ? item.fields[type.subtitle] : '') || type.label;
    }

    private visibleItems(): Item[] {
        const words = this.search.toLowerCase().split(/\s+/).filter(Boolean);

        const folder = this.folderId;

        return [...this.vault.items.values()].filter((item) => {
            if (folder !== null) {
                if (this.folders.folderOf(item.id) !== folder) return false;
            } else if (this.filter === SHARED ? this.mine(item) : this.filter && item.type !== this.filter) return false;
            // Only names and the line under them are searched, never a secret.
            const text = `${item.name} ${this.subtitle(item)} ${this.typeOf(item).label}`.toLowerCase();

            return words.every((word) => text.includes(word));
        }).sort((a, b) => a.name.localeCompare(b.name));
    }

    private weak(item: Item): boolean {
        return this.typeOf(item).fields.some((f) => f.password && item.fields[f.name] && strength(item.fields[f.name] as string) === 'Weak');
    }

    private expiry(item: Item): { text: string; passed: boolean } | null {
        let nearest: { days: number; label: string } | null = null;
        for (const f of this.typeOf(item).fields) {
            const value = item.fields[f.name];
            if (!f.expires || !value) continue;
            const days = daysUntil(value);
            if (days <= 30 && (nearest === null || days < nearest.days)) nearest = { days, label: f.label };
        }

        return nearest && { text: expiryText(nearest.label, nearest.days), passed: nearest.days < 0 };
    }

    // ---- Actions

    private async copyField(item: Item, f: ItemField): Promise<void> {
        const value = item.fields[f.name] ?? '';
        const text = f.otp ? (await totpCode(value, Date.now()))?.code : value;
        if (text) await copyText(text, f.label);
    }

    private openField(item: Item, f: ItemField): void {
        const url = safeUrl(item.fields[f.name] ?? '');
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        else toast('Only web addresses can be opened');
    }

    private async deleteItem(item: Item): Promise<void> {
        const owner = this.mine(item);
        const ok = await confirmDialog(owner ? 'Delete this item?' : 'Remove this item?', owner
            ? `"${item.name}" is deleted for you and for everyone it was shared with. This cannot be undone.`
            : `"${item.name}" disappears from your list. Its owner keeps it.`, owner ? 'Delete' : 'Remove', true);
        if (!ok) return;
        try {
            await (owner ? this.vault.remove(item) : this.vault.leave(item));
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not delete the item');

            return;
        }
        // Tidying only: a place left behind for an item that is gone does no harm.
        if (this.folders.folderOf(item.id) !== null) void this.folders.place(item.id, null).catch(() => undefined);
        toast(owner ? 'Item deleted' : 'Item removed');
        location.hash = '#/items';
        this.tick++;
    }

    private async save(event: Event, type: ItemType, item: Item | null): Promise<void> {
        event.preventDefault();
        const data = new FormData(event.target as HTMLFormElement);
        const name = String(data.get('title') ?? '').trim();
        const fields: Record<string, string> = {};
        for (const f of type.fields) fields[f.name] = String(data.get(f.name) ?? '').trim();
        // Only when the choice was on screen: otherwise the groups stay as they are.
        const badOtp = type.fields.find((f) => f.otp && fields[f.name] && !parseTotp(fields[f.name] as string));
        if (badOtp) {
            this.formError = OTP_HINT;
            return;
        }
        const chosen = data.has('has-groups') ? data.getAll('group').map(String) : null;
        const before = item && this.itemMeta?.itemId === item.id ? this.itemMeta.groups : [];
        const changed = chosen !== null && [...chosen].sort().join() !== [...before].sort().join();
        const assign = async (id: string) => {
            if (!changed) return;
            try {
                this.applyReport(await this.groups.setItemGroups(id, chosen));
            } catch {
                toast('The item is saved, but its groups could not be changed.');
            }
        };

        const chosenFolder = String(data.get('folder') ?? 'root');
        const folder = chosenFolder === 'root' ? null : chosenFolder;

        this.busy = true;
        this.formError = '';
        try {
            if (item) {
                const result = await this.vault.update(item, name, fields);
                await assign(result.item.id);
                if (result.conflictCopy) toast('Someone changed this item first. Your version was saved as a copy.');
                else toast('Item saved');
                location.hash = `#/items/${result.item.id}`;
            } else {
                const made = await this.vault.create(type.id, name, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== '')));
                if (this.folderId !== null) this.openFolder(folder);
                else if (this.filter !== type.id) this.filter = '';
                await assign(made.id);
                const filed = folder === null || await this.folders.place(made.id, folder).then(() => true, () => false);
                toast(filed ? 'Item saved' : 'The item is saved, but it could not be put in the folder.');
                location.hash = `#/items/${made.id}`;
            }
        } catch (e) {
            this.formError = e instanceof ApiError && e.status === 413 ? 'This item is too large to store.' : e instanceof Error ? e.message : 'Could not save the item.';
        } finally {
            this.busy = false;
            this.tick++;
        }
    }

    // ---- Rendering

    protected render(): TemplateResult {
        void this.tick;

        return html`<op-app-shell>
            <a slot="top" class="brand" href="#/items"><img src="/logo.png" alt="">OwnPass</a>
            <button slot="top" type="button" class="command" aria-haspopup="dialog" aria-label="Search or run a command" @click=${() => this.querySelector<OpPalette>('op-palette')?.toggle()}>
                <span>Search or run a command</span><kbd>${SHORTCUT}</kbd></button>
            <op-button slot="top" desktop-only variant="quiet" href="#/generator">Generator</op-button>
            <op-button slot="top" desktop-only variant="brand" href="#/new">Add item</op-button>
            ${this.renderNav()}
            ${this.blockedView.map((b) => html`<op-notice slot="banner" band><strong>The key of ${b.name} changed.</strong> Items from this account are hidden until you decide.
                It was <span class="secret">${b.pinned}</span> and is now <span class="secret">${b.offered}</span>. Ask ${b.name} in person or by phone which one is right.
                <op-button slot="action" variant="quiet" size="small" @click=${() => void this.acceptOwnerKey(b.id)}>Trust the new key</op-button></op-notice>`)}
            ${this.pending.map((p) => html`<op-notice slot="banner" band><strong>${this.sharing.nameOf(p.accountId) ?? 'Someone'} was added to ${p.groupName}.</strong>
                ${p.items.length === 1 ? 'One of your items is' : `${p.items.length} of your items are`} in this group. Share with them too?
                <op-button slot="action" variant="quiet" size="small" @click=${() => void this.acceptPending(p)}>Share</op-button></op-notice>`)}
            ${this.requests.map((g) => html`<op-notice slot="banner" band><strong>${g.status === 'released' ? `${g.contact.name} can read your passwords.` : `${g.contact.name} asked for access to your passwords.`}</strong>
                ${g.status === 'released' ? 'You can still take the access back.' : `They get it on ${longDate(g.availableAt ?? '')} unless you refuse.`}
                <op-button slot="action" variant="quiet" size="small" href="#/emergency">Review</op-button></op-notice>`)}
            ${this.notices.length ? html`<op-notice slot="banner" band>${this.notices.join(' ')}<op-button slot="action" variant="quiet" size="small" @click=${() => { this.notices = []; }}>Dismiss</op-button></op-notice>` : nothing}
            ${this.renderAccountStrip()}${this.renderPage()}
        </op-app-shell>
        <op-palette .vault=${this.vault} .onLock=${() => this.onLock()} .onLogout=${() => this.onLogout()}></op-palette>`;
    }

    private renderPage(): TemplateResult {
        switch (this.route.page) {
            case 'share': return this.renderShare();
            case 'new': return this.renderNew();
            case 'edit': return this.renderEdit();
            case 'profile': return html`<op-profile .section=${this.route.id ?? 'details'} .vault=${this.vault} .groups=${this.groups} .folders=${this.folders} .sharing=${this.sharing} .onRotated=${() => void this.refresh()} .onImported=${() => this.requestUpdate()} .onLock=${() => this.onLock()}></op-profile>`;
            case 'folder': return html`<op-folder .folders=${this.folders} .folderId=${this.route.id ?? ''} .parentId=${this.route.extra ?? null}
                .onDone=${(id: string | null) => { this.openFolder(id); this.tick++; location.hash = '#/items'; }}></op-folder>`;
            case 'devices': return html`<op-devices></op-devices>`;
            case 'generator': return html`<op-generator></op-generator>`;
            case 'groups': return html`<op-groups .groups=${this.groups} .sharing=${this.sharing} .vault=${this.vault} .groupId=${this.route.id ?? ''} .onChanged=${(r: ReconcileReport) => this.applyReport(r)}></op-groups>`;
            case 'emergency': return html`<op-emergency .emergency=${this.emergency} .sharing=${this.sharing} .vault=${this.vault} .grantId=${this.route.id ?? ''}></op-emergency>`;
            case 'applications': return html`<op-applications></op-applications>`;
            case 'accounts': return html`<op-accounts view="list"></op-accounts>`;
            case 'invite': return html`<op-accounts view="invite"></op-accounts>`;
            case 'types': return html`<op-types .vault=${this.vault} .typeId=${this.route.id ?? ''} .source=${this.route.extra ?? ''}></op-types>`;
            default: return this.renderItems();
        }
    }

    private renderNav(): TemplateResult {
        const items = [...this.vault.items.values()];
        const entry = (type: string, label: string, count: number) => html`<op-nav-link slot="nav" desktop-only href="#/items" ?current=${this.route.page === 'items' && this.filter === type}
            @click=${() => { this.filter = type; this.revealed = ''; }}>${label}<small slot="end">${count}</small></op-nav-link>`;
        const me = this.vault.accountId;
        const name = this.vault.displayName;

        const account = accountPath(this.route.page, this.route.id);

        return html`${account ? html`<op-nav-link slot="nav" desktop-only href="#/items">\u2190 Back to items</op-nav-link>${this.renderAccountLinks(account)}`
                : html`${entry('', 'All items', items.length)}${entry(SHARED, 'Shared with me', items.filter((i) => i.ownerId !== me).length)}
                    ${this.folders.tree().length ? html`<op-nav-heading slot="nav" desktop-only>Folders</op-nav-heading>
                        ${this.folders.tree().map((f) => html`<op-nav-link slot="nav" desktop-only href="#/items" style=${`padding-left: ${f.depth * 14}px`} ?current=${this.route.page === 'items' && this.folderId === f.id}
                            @click=${() => this.openFolder(f.id)}>${f.name}<small slot="end">${items.filter((i) => this.folders.folderOf(i.id) === f.id).length}</small></op-nav-link>`)}
                        ${this.usedTypes().length ? html`<op-nav-heading slot="nav" desktop-only>Types</op-nav-heading>` : nothing}` : nothing}
                    ${this.usedTypes().map((t) => entry(t.id, t.plural ?? t.label, items.filter((i) => i.type === t.id).length))}`}
            <div slot="nav" class="who-area">
            <button type="button" class="who" popovertarget="account"><span class="avatar" aria-hidden="true">${name.charAt(0)}</span><span>${name}</span></button>
            <div id="account" class="account" popover>
                ${[['profile', 'Profile'], ['groups', 'Groups'], ['emergency', 'Emergency access'], ['devices', 'Devices'], ...(this.vault.isAdmin ? [['types', 'Item types'], ['applications', 'Applications'], ['accounts', 'Accounts']] : [])].map(([route, label]) =>
                    html`<a href=${`#/${route}`} ?aria-current=${this.route.page === route ? 'page' : false} @click=${() => (this.querySelector('#account') as HTMLElement | null)?.hidePopover()}>${label}</a>`)}
                <button type="button" @click=${() => this.onLock()}>Lock</button>
                <button type="button" @click=${() => this.onLogout()}>Log out</button></div></div>`;
    }

    private renderAccountLinks(current: string): TemplateResult[] {
        return accountMenu(this.vault.isAdmin).map((group) => html`<op-nav-heading slot="nav" desktop-only>${group.title}</op-nav-heading>
            ${group.pages.map((p) => html`<op-nav-link slot="nav" desktop-only href=${`#/${p.path}`} ?current=${p.path === current}>${p.label}</op-nav-link>`)}`);
    }

    /** A narrow screen has no sidebar, so the account pages are listed above the page. */
    private renderAccountStrip(): TemplateResult | typeof nothing {
        const current = accountPath(this.route.page, this.route.id);

        return current ? html`<nav class="strip" aria-label="Account pages">${accountMenu(this.vault.isAdmin).flatMap((group) => group.pages).map((p) => html`<a href=${`#/${p.path}`} aria-current=${p.path === current ? 'page' : nothing}>${p.label}</a>`)}</nav>` : nothing;
    }

    private renderItems(): TemplateResult {
        const found = this.visibleItems();
        const selected = this.route.id ? this.vault.items.get(this.route.id) : undefined;
        const folder = this.folderId;
        const typeOptions = [{ value: '', label: 'All items' }, { value: SHARED, label: 'Shared with me' },
            ...this.folders.tree().map((f) => ({ value: FOLDER + f.id, label: `Folder: ${this.folders.path(f.id).map((p) => p.name).join(' / ')}` })),
            ...this.usedTypes().map((t) => ({ value: t.id, label: t.label }))];
        const subfolders = folder === null ? [] : this.folders.children(folder);
        const none = this.search ? 'No item matches your search.' : folder !== null ? 'No items in this folder.' : this.vault.items.size === 0 ? 'No items yet.' : this.filter === SHARED ? 'Nobody has shared an item with you yet.' : 'No items of this type.';

        return html`<op-split-view ?open=${selected !== undefined}>
            <div slot="list" class="side">
                <op-select class="type-filter" label="Show" .options=${typeOptions} .value=${this.filter} @op-change=${(e: CustomEvent<{ value: string }>) => { this.filter = e.detail.value; }}></op-select>
                ${this.folders.available ? this.renderFolderBar() : nothing}
                <div class="list">${subfolders.map((f) => html`<op-entry-card entryId=${f.id} heading=${f.name} detail="Folder" @op-select=${() => this.openFolder(f.id)}><span slot="icon">${folderIcon}</span></op-entry-card>`)}
                    ${found.length ? found.map((item) => this.renderListItem(item, item === selected)) : subfolders.length ? nothing : html`<op-empty>${none}</op-empty>`}</div></div>
            <div slot="detail">${selected ? this.renderDetail(selected) : this.vault.items.size
                ? html`<op-empty>Choose an item.</op-empty>`
                : html`<op-empty heading="You have no items yet.">Add your first login, card or note.<op-button slot="action" href="#/new">Add item</op-button></op-empty>`}</div></op-split-view>`;
    }

    /** Above the list: where you are, and what can be done with folders from there. */
    private renderFolderBar(): TemplateResult | typeof nothing {
        const folder = this.folderId;
        if (folder === null) {
            return this.filter ? nothing : html`<div class="folder-bar"><op-button variant="subtle" size="small" href="#/folder/new">New folder</op-button></div>`;
        }
        const path = this.folders.path(folder);

        return html`<div class="folder-bar">
            <nav aria-label="Folder path"><button type="button" @click=${() => this.openFolder(null)}>All items</button>${path.map((f, i) => html` / ${i === path.length - 1
                ? html`<strong>${f.name}</strong>` : html`<button type="button" @click=${() => this.openFolder(f.id)}>${f.name}</button>`}`)}</nav>
            <op-button variant="subtle" size="small" href=${`#/folder/new/${folder}`}>New folder</op-button>
            <op-button variant="subtle" size="small" href=${`#/folder/${folder}`}>Edit folder</op-button></div>`;
    }

    private renderListItem(item: Item, current: boolean): TemplateResult {
        const expiry = this.expiry(item);
        const shared = !this.mine(item) ? `Shared by ${this.sharing.nameOf(item.ownerId) ?? 'someone'}` : item.shares.length ? `Shared with ${item.shares.length === 1 ? (this.sharing.nameOf(item.shares[0]?.recipientId ?? '') ?? '1 person') : `${item.shares.length} people`}` : '';
        const warning = this.weak(item) ? 'Weak password' : expiry?.text ?? '';

        return html`<op-entry-card entryId=${item.id} heading=${item.name} detail=${[this.subtitle(item), shared].filter(Boolean).join(' \u00b7 ')} type=${warning} ?selected=${current}
            @op-select=${() => { location.hash = `#/items/${item.id}`; }}><span slot="icon">${siteIcon(item.type, this.icons.load(item.fields.url ?? ''))}</span></op-entry-card>`;
    }

    private renderDetail(item: Item): TemplateResult {
        const type = this.typeOf(item);
        const known = new Set(type.fields.map((f) => f.name));
        const unknown = Object.keys(item.fields).filter((name) => !known.has(name));

        return html`<op-page-head flush heading=${item.name}>
            <a slot="back" class="back" href="#/items" aria-label="Back to items"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6"/></svg></a>
            <op-badge href="#/items" @click=${() => { this.filter = item.type; }}>${type.label}</op-badge>
            <op-menu slot="action" label=${`Actions for ${item.name}`}>
                ${this.canEdit(item) ? html`<a href=${`#/edit/${item.id}`}>Edit</a>` : nothing}
                ${this.mine(item) ? html`<a href=${`#/share/${item.id}`}>Share</a>` : nothing}
                <button type="button" danger @click=${() => void this.deleteItem(item)}>${this.mine(item) ? 'Delete' : 'Remove from my list'}</button></op-menu></op-page-head>
            ${this.renderBarcodes(item, type)}
            <div class="rows">${type.fields.map((f) => this.renderField(item, f))}${unknown.map((name) => this.renderField(item, name === 'otp'
                // Logins used to hold a one-time code. A saved one is still a setup key, not plain text.
                ? { name, label: 'One-time code', secret: true, otp: true } : { name, label: name }))}</div>
            <section class="meta" aria-label="About this item"><h3>About this item</h3><dl>
                ${this.folders.tree().length ? html`<div><dt>Folder</dt><dd><op-select hide-label label="Folder" .options=${folderOptions(this.folders)} .value=${live(this.folders.folderOf(item.id) ?? 'root')}
                    @op-change=${(e: CustomEvent<{ value: string }>) => void this.move(item, e.detail.value === 'root' ? null : e.detail.value)}></op-select></dd></div>` : nothing}
                ${this.mine(item)
                    ? html`<div><dt>Shared with</dt><dd>${item.shares.length ? item.shares.map((sh) => html`${this.sharing.nameOf(sh.recipientId) ?? 'Someone'} <span class="muted">${sh.access === 'edit' ? 'can edit' : 'can view'}</span><br>`) : html`<span class="muted">Only you</span>`}</dd>
                        <dd class="act"><a class="btn quiet" href=${`#/share/${item.id}`}>${item.shares.length ? 'Change' : 'Share'}</a></dd></div>
                        ${this.itemMeta?.itemId === item.id && this.groupNames(this.itemMeta.groups).length
                            ? html`<div><dt>Groups</dt><dd>${this.groupNames(this.itemMeta.groups).join(', ')}</dd></div>` : nothing}`
                    : html`<div><dt>Shared by</dt><dd>${this.sharing.nameOf(item.ownerId) ?? 'Another account on this server'}</dd></div>
                        <div><dt>Your access</dt><dd>${this.canEdit(item) ? 'Can view and edit' : 'Can view only'}</dd></div>`}
                <div><dt>Last changed</dt><dd>${new Date(item.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</dd></div></dl></section>`;
    }

    /** A number that has to be scanned, such as a loyalty card, drawn as a barcode. */
    private renderBarcodes(item: Item, type: ItemType): TemplateResult[] {
        const chooser = type.fields.find((f) => f.barcodeFormat);

        return type.fields.filter((f) => f.barcode && item.fields[f.name]).map((f) => {
            const number = item.fields[f.name] as string;
            const format = chooser ? item.fields[chooser.name] ?? '' : '';
            const drawn = drawing(number, format);

            return html`<div class="scan">${drawn ? html`${renderDrawing(drawn, format === 'QR code' ? 'QR code of the card number' : 'Barcode of the card number')}<p class="secret">${number}</p>`
                : html`<p class="muted">This number cannot be drawn as a ${format && format !== 'Automatic' ? 'barcode of this format. Pick another format when you edit the item.' : 'barcode.'}</p>`}</div>`;
        });
    }

    private stateTag(state: PinState): TemplateResult {
        return html`<op-badge variant=${state === 'changed' ? 'weak' : state === 'verified' ? 'neutral' : 'fair'}>${stateText[state]}</op-badge>`;
    }

    /** One person with their fingerprint, so it can be compared out of band (crypto-spec 7.8.6). */
    private personLine(person: Person, extra: TemplateResult | typeof nothing): TemplateResult {
        return html`<op-list-row role="listitem" heading=${person.name} detail=${person.email}>
            <span slot="status">${this.stateTag(person.state)}</span>${extra}
            <span class="secret fingerprint" title="Fingerprint of their key">${person.fingerprint}</span>
            ${person.state === 'pinned' || person.state === 'new' ? html` <op-button variant="subtle" size="small" @click=${() => void this.verify(person)}>I compared it</op-button>` : nothing}
            ${person.state === 'changed' ? html` <op-button variant="quiet" size="small" @click=${() => void this.acceptPersonKey(person)}>Trust the new key</op-button>` : nothing}</op-list-row>`;
    }

    private renderShare(): TemplateResult {
        const item = this.route.id ? this.vault.items.get(this.route.id) : undefined;
        if (!item || !this.mine(item)) return html`<div class="page"><op-empty heading="Only the owner can share an item."><op-button slot="action" href="#/items">Back to items</op-button></op-empty></div>`;
        const accessSelect = (value: string, onChange: (v: string) => void, label: string) => html`<op-select slot="actions" class="access" hide-label label=${label} .value=${value}
            .options=${[{ value: 'view', label: 'Can view' }, { value: 'edit', label: 'Can edit' }]} @op-change=${(e: CustomEvent<{ value: string }>) => onChange(e.detail.value)}></op-select>`;

        const managed = this.itemMeta?.itemId === item.id ? this.itemMeta.auto : {};

        return html`<div class="page"><op-page-head heading=${`Share ${item.name}`}><op-button slot="action" variant="quiet" href=${`#/items/${item.id}`}>Done</op-button></op-page-head>
            <p class="muted">Sharing gives a person the key to this item. It is wrapped for them on this device, so the server never sees it. Compare the fingerprints below with the person, in person or by phone, to be sure nobody swapped a key.</p>
            <p style="margin-top: 12px;">Your own fingerprint: <span class="secret">${this.ownFingerprint}</span></p>
            ${this.formError ? html`<op-notice variant="error">${this.formError}</op-notice>` : nothing}
            <h3 class="share-h">Shared with</h3>
            <div role="list">${this.people.recipients.length ? this.people.recipients.map((p) => this.personLine(p, managed[p.id]
                ? html`<span slot="actions" class="muted">${p.access === 'edit' ? 'Can edit' : 'Can view'} through a group. Change the group, or take the item out of it.</span>`
                : html`${accessSelect(p.access, (v) => void this.changeAccess(item, p, v), `Access of ${p.name}`)}<op-button slot="actions" variant="danger" size="small" @click=${() => void this.stopSharing(item, p)}>Stop sharing</op-button>`))
                : html`<op-empty heading="Only you can open this item."></op-empty>`}</div>
            <h3 class="share-h">Share with someone</h3>
            <op-input search type="search" label="Search people on this server" placeholder="Search by name or e-mail address" autocomplete="off" .value=${this.shareQuery}
                @op-input=${(e: CustomEvent<{ value: string }>) => { this.shareQuery = e.detail.value; void this.loadShare(); }}></op-input>
            <div role="list">${this.people.results.length ? this.people.results.map((p) => {
                let access = 'view';

                return this.personLine(p, html`${accessSelect('view', (v) => { access = v; }, `Access for ${p.name}`)}
                    <op-button slot="actions" size="small" ?disabled=${p.state === 'changed'} @click=${() => void this.addShare(item, p, access)}>Share</op-button>`);
            }) : html`<op-empty heading=${this.shareQuery ? 'Nobody matches.' : 'Nobody else is on this server yet. Invite people from the administration.'}></op-empty>`}</div></div>`;
    }

    private renderField(item: Item, f: ItemField): TemplateResult | typeof nothing {
        const value = item.fields[f.name];
        if (!value) return nothing;
        const shown = this.revealed === `${item.id}:${f.name}`;
        const copyable = f.otp || f.secret || f.copy || f.open;
        const look = f.otp ? 'otp' : f.secret && f.type === 'textarea' ? 'secret long' : f.secret ? 'secret pass' : f.type === 'textarea' ? 'long' : '';
        const days = f.expires ? daysUntil(value) : Infinity;
        const rating = f.password ? strength(value) : 'Strong';
        let content: TemplateResult | string = value;
        let menu: TemplateResult | typeof nothing = nothing;
        const label = f.label.toLowerCase();

        if (f.otp) {
            content = html`<op-otp .value=${value}></op-otp>`;
        } else if (f.secret) {
            content = html`${f.type === 'textarea' ? (shown ? value : dots) : html`<op-password .value=${value} .shown=${shown}></op-password>`}${rating === 'Strong' ? nothing : html` <op-badge variant=${rating === 'Weak' ? 'weak' : 'fair'}>${rating}</op-badge>`}`;
            menu = html`<op-menu slot="tools" label=${`More actions for ${f.label}`}><button type="button" @click=${() => { this.revealed = shown ? '' : `${item.id}:${f.name}`; }}>${shown ? 'Hide' : 'Show'}</button></op-menu>`;
        } else if (f.open) {
            menu = html`<op-menu slot="tools" label=${`More actions for ${f.label}`}><button type="button" @click=${() => this.openField(item, f)}>Open site</button></op-menu>`;
        }

        return html`<op-data-row label=${f.label} ?long=${f.type === 'textarea'}>${copyable
            ? html`<op-copyable label=${`Copy ${label}`} ?mono=${f.secret === true} ?large=${look === 'secret pass'} @op-copy=${() => void this.copyField(item, f)}>${content}</op-copyable>`
            : content}${days <= 30 ? html` <span class="warn ${days < 0 ? '' : 'soon'}">${expiryText(f.label, days)}</span>` : nothing}${menu}</op-data-row>`;
    }

    private renderNew(): TemplateResult {
        const type = this.route.id ? typeById(this.vault.types, this.route.id) : undefined;
        if (type) return this.renderForm(type, null);

        const words = this.typeSearch.toLowerCase().split(/\s+/).filter(Boolean);
        const searching = words.length > 0;
        const used = (id: string) => [...this.vault.items.values()].filter((i) => i.type === id && this.mine(i)).length;
        const byLabel = (a: ItemType, b: ItemType) => a.label.localeCompare(b.label);
        const card = (t: ItemType, via: string | null, first = false) => html`<li><op-type-card typeId=${t.id} heading=${t.label} icon=${t.id} href=${`#/new/${t.id}`} ?first=${first} via=${via ?? ''}>${via ? nothing : t.fields.slice(0, 4).map((f) => f.label).join(', ')}</op-type-card></li>`;
        const group = (title: string, types: ItemType[]) => (types.length ? html`<section class="type-group"><h3>${title}</h3><ul class="type-grid">${types.map((t) => card(t, null))}</ul></section>` : nothing);

        let body: TemplateResult;
        if (searching) {
            const found = this.types.map((t) => ({ t, m: matchType(t, words) })).filter((x) => x.m.matches);
            body = found.length ? html`<section class="type-group"><ul class="type-grid">${found.map((x, i) => card(x.t, x.m.via, i === 0))}</ul>
                <p class="muted" style="margin-top: 12px;">Press Enter to choose ${found[0]?.t.label}.</p></section>`
                : html`<op-empty heading=${`No type for \u201c${this.typeSearch.trim()}\u201d`}>${this.vault.isAdmin ? html`You can <a href="#/types/new">create an item type</a>.` : 'Ask an administrator to add a type.'}</op-empty>`;
        } else {
            const recent = this.types.filter((t) => used(t.id) > 0).sort((a, b) => used(b.id) - used(a.id)).slice(0, 4);
            const shown = new Set(recent.map((t) => t.id));
            const popular = POPULAR.map((id) => typeById(this.vault.types, id)).filter((t): t is ItemType => t !== undefined && !shown.has(t.id));
            for (const t of popular) shown.add(t.id);
            body = html`${group('Most used', recent)}${group('Popular', popular)}${group('More types', this.types.filter((t) => !shown.has(t.id)).sort(byLabel))}`;
        }

        return html`<div class="page"><op-page-head heading="Add item">What kind of item is it? Search by what you know it as, such as website, router or passport.</op-page-head>
            <div class="template-search"><op-input search type="search" label="Search types" placeholder="Search types" autocomplete="off" autofocus .value=${this.typeSearch}
                @op-input=${(e: CustomEvent<{ value: string }>) => { this.typeSearch = e.detail.value; }}
                @keydown=${(e: KeyboardEvent) => {
                    if (e.key !== 'Enter' || !searching) return;
                    e.preventDefault();
                    const first = this.types.find((t) => matchType(t, words).matches);
                    if (first) location.hash = `#/new/${first.id}`;
                }}></div>${body}</div>`;
    }

    private renderEdit(): TemplateResult {
        const item = this.route.id ? this.vault.items.get(this.route.id) : undefined;
        if (!item || !this.canEdit(item)) return html`<div class="page"><op-empty heading="This item cannot be edited."><op-button slot="action" href="#/items">Back to items</op-button></op-empty></div>`;

        return this.renderForm(this.typeOf(item), item);
    }

    private renderGroupChoice(item: Item | null): TemplateResult | typeof nothing {
        const all = this.groups.list();
        if (!all.length || (item && (!this.mine(item) || this.itemMeta?.itemId !== item.id))) return nothing;
        const current = item ? this.itemMeta?.groups ?? [] : [];

        return html`<fieldset class="groups"><legend>Share with groups</legend><input type="hidden" name="has-groups" value="1">
            ${all.map((g) => html`<op-checkbox name="group" value=${g.id} ?checked=${current.includes(g.id)}>${g.name}
                <span slot="hint">${this.groups.others(g).map((m) => this.sharing.nameOf(m.id) ?? 'Someone').join(', ') || 'Only you so far'}</span></op-checkbox>`)}</fieldset>`;
    }

    private renderForm(type: ItemType, item: Item | null): TemplateResult {
        const values = item?.fields ?? {};

        return html`<div class="page"><op-page-head heading=${item ? `Edit ${/^Wi-Fi/.test(type.label) ? type.label : type.label.toLowerCase()}` : 'Add item'}></op-page-head>
            <form class="item-form" @submit=${(e: Event) => void this.save(e, type, item)}>
                ${item ? nothing : html`<div class="kind"><span>Type</span><op-badge>${type.label}</op-badge> <a href="#/new">Change</a></div>`}
                <op-input name="title" label="Name" required maxlength="200" .value=${item?.name ?? ''}></op-input>
                ${type.fields.map((f) => itemInput(f, values[f.name] ?? ''))}
                ${!item && this.folders.tree().length ? html`<op-select name="folder" label="Folder" .options=${folderOptions(this.folders)} .value=${this.folderId ?? 'root'}></op-select>` : nothing}
                ${this.renderGroupChoice(item)}
                ${this.formError ? html`<op-notice variant="error">${this.formError}</op-notice>` : nothing}
                <div class="actions"><op-button variant="quiet" href=${item ? `#/items/${item.id}` : '#/items'}>Cancel</op-button><op-button type="submit" ?disabled=${this.busy}>${this.busy ? 'Saving...' : 'Save item'}</op-button></div>
            </form></div>`;
    }

}

customElements.define('op-vault', OpVault);
