import { html, LitElement, type TemplateResult } from 'lit';
import type { Unlocked } from '@ownpass/web-core/auth/login';
import { Folders } from '@ownpass/web-core/vault/folders';
import { Emergency } from '@ownpass/web-core/vault/emergency';
import { Groups, LocalAcceptStore } from '@ownpass/web-core/vault/groups';
import { LocalPinStore, Pins } from '@ownpass/web-core/vault/pins';
import { Sharing } from '@ownpass/web-core/vault/sharing';
import { LocalSeenStore, Vault } from '@ownpass/web-core/vault/vault';
import { api, state } from '@ownpass/web-core/ui/context';
import '@ownpass/web-core/ui/auth';
import './vault';
import '@ownpass/web-core/ui/unlock';
import type { Account } from '@ownpass/web-core/api/types';
import '@ownpass/design-system';
import { brandAside } from '@ownpass/web-core/ui/brand';
import { toast } from '@ownpass/web-core/ui/toast';

/** A vault locks after this long without the person touching the page (crypto-spec 8.1). */
const AUTO_LOCK_MS = 15 * 60 * 1000;

/** The root element: the screens before login, and the signed in application after it. */
export class OpApp extends LitElement {
    static properties = { vault: { state: true }, sharing: { state: true }, groups: { state: true }, folders: { state: true }, emergency: { state: true }, locked: { state: true }, loading: { state: true }, failure: { state: true } };

    declare vault: Vault | null;
    declare sharing: Sharing | null;
    declare groups: Groups | null;
    declare emergency: Emergency | null;
    declare folders: Folders | null;
    /** The page a mail linked to, shown after logging in. */
    private wanted = '';
    declare locked: Account | null;
    declare loading: boolean;
    declare failure: string;
    private lockTimer: number | undefined;

    constructor() {
        super();
        this.vault = null;
        this.sharing = null;
        this.groups = null;
        this.emergency = null;
        this.folders = null;
        this.locked = null;
        this.loading = false;
        this.failure = '';
    }

    createRenderRoot(): this {
        return this;
    }

    connectedCallback(): void {
        super.connectedCallback();
        // An invitation e-mail links to /register?invitation=..., which the single page app turns into a route.
        if (location.pathname === '/register') {
            history.replaceState(null, '', `/#/register${location.search}`);
        }
        if (location.hash === '#/emergency') this.wanted = location.hash;
        api.onSessionLost = () => this.signOut('Your session ended. Log in again.');
        for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, this.touch, { passive: true });
    }

    disconnectedCallback(): void {
        for (const event of ['pointerdown', 'keydown']) window.removeEventListener(event, this.touch);
        window.clearTimeout(this.lockTimer);
        super.disconnectedCallback();
    }

    private touch = (): void => {
        if (this.vault === null) return;
        window.clearTimeout(this.lockTimer);
        this.lockTimer = window.setTimeout(() => this.lock('Locked after 15 minutes without activity.'), AUTO_LOCK_MS);
    };

    private async signedIn(unlocked: Unlocked): Promise<void> {
        state.unlocked = unlocked;
        this.loading = true;
        this.failure = '';
        const vault = new Vault(api, unlocked, new LocalSeenStore(unlocked.account.id), new Pins(new LocalPinStore(unlocked.account.id)));
        const sharing = new Sharing(api, vault, unlocked.secretKey);
        const folders = new Folders(api, unlocked.account.id, unlocked.secretKey);
        try {
            await vault.loadTypes();
            await sharing.loadDirectory().catch(() => undefined);
            await vault.sync();
        } catch {
            this.failure = 'Your vault could not be loaded. Check that the server is running and try again.';
        }
        // Without them the vault is still usable, as one flat list.
        await folders.load().catch(() => { this.failure ||= 'Your folders could not be loaded.'; });
        this.folders = folders;
        this.sharing = sharing;
        this.groups = new Groups(vault, sharing, unlocked.secretKey, new LocalAcceptStore(unlocked.account.id));
        this.emergency = new Emergency(api, unlocked, vault.pins);
        this.vault = vault;
        this.loading = false;
        location.hash = this.wanted || '#/items';
        this.wanted = '';
        this.touch();
    }

    /** Drops every key and decrypted record but keeps the server session. The password opens it again. */
    private lock(message?: string): void {
        if (this.vault === null) return;
        const account = state.unlocked?.account ?? null;
        this.vault.lock();
        window.clearTimeout(this.lockTimer);
        state.unlocked = null;
        this.vault = null;
        this.sharing = null;
        this.groups = null;
        this.emergency = null;
        this.folders = null;
        this.locked = account;
        if (message) toast(message);
    }

    /** Drops every key and every decrypted record, and shows the login again. */
    private signOut(message?: string): void {
        this.vault?.lock();
        window.clearTimeout(this.lockTimer);
        state.unlocked = null;
        this.vault = null;
        this.sharing = null;
        this.groups = null;
        this.emergency = null;
        this.folders = null;
        this.locked = null;
        api.setSession(null);
        location.hash = '#/login';
        if (message) toast(message);
    }

    private async logout(message?: string): Promise<void> {
        try {
            await api.post('/v1/auth/logout');
        } catch {
            // The session may be gone already. Locking does not depend on the server.
        }
        this.signOut(message);
    }

    protected render(): TemplateResult {
        if (this.loading) {
            return html`<op-auth-layout heading=${brandAside.heading} text=${brandAside.text} logo=${brandAside.logo} logoAlt=${brandAside.logoAlt}><h1>Opening your vault</h1><p class="muted">Decrypting your items on this device.</p></op-auth-layout>`;
        }
        if (this.locked !== null && this.vault === null) {
            return html`<op-unlock .account=${this.locked} .onUnlocked=${(u: Unlocked) => { this.locked = null; void this.signedIn(u); }} .onLogout=${() => void this.logout()}></op-unlock>`;
        }
        if (this.vault === null || this.sharing === null || this.groups === null || this.emergency === null || this.folders === null) {
            return html`<op-auth .onSignedIn=${(u: Unlocked) => void this.signedIn(u)}></op-auth>`;
        }

        return html`${this.failure ? html`<op-notice variant="error" band>${this.failure}</op-notice>` : ''}<op-vault .vault=${this.vault} .sharing=${this.sharing} .groups=${this.groups} .emergency=${this.emergency} .folders=${this.folders} .onLock=${() => this.lock()} .onLogout=${() => void this.logout()}></op-vault>`;
    }
}

customElements.define('op-app', OpApp);
