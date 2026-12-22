import { html, nothing, type TemplateResult } from 'lit';
import type { ServerInfo } from '@ownpass/web-core/api/types';
import { authProof, errorText, formValues, longDate, pageHead } from '@ownpass/web-core/ui/common';
import { copyText } from '@ownpass/web-core/ui/clipboard';
import { api } from '@ownpass/web-core/ui/context';
import { LightElement } from '@ownpass/web-core/ui/light';
import { toast } from '@ownpass/web-core/ui/toast';
import { DEFAULT_WAIT_DAYS, MAX_CONTACTS, MAX_WAIT_DAYS, type Emergency, type EmergencyVault, type Grant } from '@ownpass/web-core/vault/emergency';
import { typeById } from '@ownpass/web-core/vault/itemTypes';
import { fingerprintOf, PinChangedError } from '@ownpass/web-core/vault/pins';
import type { Person, Sharing } from '@ownpass/web-core/vault/sharing';
import type { Item, Vault } from '@ownpass/web-core/vault/vault';
import '@ownpass/design-system';
import { confirmDialog } from './confirm';
import './otp';

const days = (n: number): string => (n === 1 ? '1 day' : `${n} days`);

/** Trusted contacts: whom we trust, who trusts us, and the vault of someone whose waiting period is over. */
export class OpEmergency extends LightElement {
    static properties = {
        emergency: { attribute: false }, sharing: { attribute: false }, vault: { attribute: false }, grantId: { attribute: false },
        granted: { state: true }, received: { state: true }, people: { state: true }, chosen: { state: true }, editing: { state: true },
        ownFingerprint: { state: true }, opened: { state: true }, selected: { state: true }, shown: { state: true }, failure: { state: true }, busy: { state: true }, off: { state: true }, loaded: { state: true },
    };

    declare emergency: Emergency;
    declare sharing: Sharing;
    declare vault: Vault;
    /** The grant whose vault is on screen, or empty for the overview. */
    declare grantId: string;
    declare granted: Grant[];
    declare received: Grant[];
    declare people: Person[];
    /** The person picked in the form for a new contact. */
    declare chosen: string;
    /** The grant whose waiting period is being changed. */
    declare editing: string;
    declare ownFingerprint: string;
    declare opened: (EmergencyVault & { grantId: string; owner: string }) | null;
    declare selected: string;
    /** The secret fields that are on screen, as item id and field name. */
    declare shown: string[];
    declare failure: string;
    declare busy: boolean;
    declare off: boolean;
    declare loaded: boolean;

    constructor() {
        super();
        this.grantId = '';
        this.granted = [];
        this.received = [];
        this.people = [];
        this.chosen = '';
        this.editing = '';
        this.ownFingerprint = '';
        this.opened = null;
        this.selected = '';
        this.shown = [];
        this.failure = '';
        this.busy = false;
        this.off = false;
        this.loaded = false;
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.load();
        void fingerprintOf(this.vault.publicKey).then((f) => { this.ownFingerprint = f; });
        void api.get<ServerInfo>('/v1/server', { credential: 'none' }).then((info) => { this.off = info.emergencyAccess === false; }, () => undefined);
        void this.sharing.loadDirectory().catch(() => undefined).then(() => this.sharing.search('')).then((people) => { this.people = people; });
    }

    protected updated(changed: Map<string, unknown>): void {
        if (changed.has('grantId')) {
            // Nothing of someone else's vault stays around once it is left.
            this.opened = null;
            this.selected = '';
            this.shown = [];
            this.failure = '';
        }
        if (this.grantId && this.loaded && !this.opened && !this.busy && !this.failure) void this.open();
    }

    private async load(): Promise<void> {
        try {
            const grants = await this.emergency.list();
            this.granted = grants.granted;
            this.received = grants.received;
        } catch (e) {
            this.failure = errorText(e);
        }
        this.loaded = true;
    }

    private async run(work: () => Promise<unknown>, done?: string): Promise<boolean> {
        this.failure = '';
        this.busy = true;
        let worked = false;
        try {
            await work();
            worked = true;
            if (done) toast(done);
        } catch (e) {
            this.failure = e instanceof PinChangedError
                ? 'The key of this account differs from the one this device saw before. Ask them which one is right, and accept it on the sharing page first.'
                : errorText(e);
        }
        this.busy = false;
        await this.load();
        window.dispatchEvent(new CustomEvent('ownpass-emergency'));

        return worked;
    }

    private async add(event: Event): Promise<void> {
        const form = event.target as HTMLFormElement;
        const { waitDays, password, compared } = formValues(event);
        const person = this.people.find((p) => p.id === this.chosen);
        if (!person) {
            this.failure = 'Choose who to trust.';

            return;
        }
        if (!compared) {
            this.failure = 'Compare the fingerprint with them first.';

            return;
        }
        const wait = Number(waitDays);
        if (!Number.isInteger(wait) || wait < 1 || wait > MAX_WAIT_DAYS) {
            this.failure = `The waiting period is a whole number of days from 1 to ${MAX_WAIT_DAYS}.`;

            return;
        }
        if (await this.run(async () => this.emergency.add(person, wait, await authProof(password ?? '')), `${person.name} is now a trusted contact`)) {
            form.reset();
            this.chosen = '';
        }
    }

    private async changeWait(event: Event, grant: Grant): Promise<void> {
        const { waitDays, password } = formValues(event);
        const wait = Number(waitDays);
        if (!Number.isInteger(wait) || wait < 1 || wait > MAX_WAIT_DAYS) {
            this.failure = `The waiting period is a whole number of days from 1 to ${MAX_WAIT_DAYS}.`;

            return;
        }
        if (await this.run(async () => this.emergency.setWaitDays(grant.id, wait, await authProof(password ?? '')), 'Waiting period changed')) this.editing = '';
    }

    private async removeGrant(grant: Grant, mine: boolean): Promise<void> {
        const name = mine ? grant.contact.name : grant.owner.name;
        const ok = await confirmDialog(mine ? `Remove ${name} as a trusted contact?` : `Stop being a trusted contact of ${name}?`,
            mine ? 'They can no longer ask for access. If they already opened your vault, they may have kept what they saw: change your vault key and your passwords.'
                : 'You can no longer ask for access to their passwords. Only they can add you again.', 'Remove', true);
        if (ok) await this.run(() => this.emergency.remove(grant.id), 'Removed');
    }

    private async request(grant: Grant): Promise<void> {
        const ok = await confirmDialog(`Ask for access to the passwords of ${grant.owner.name}?`,
            `${grant.owner.name} gets an e-mail now and can refuse. If they do not, you get access in ${days(grant.waitDays)}.`, 'Ask for access');
        if (ok) await this.run(() => this.emergency.request(grant.id), 'Request sent');
    }

    private async open(): Promise<void> {
        const grant = this.received.find((g) => g.id === this.grantId);
        if (!grant || grant.status !== 'released') {
            this.failure = 'This vault is not open to you.';

            return;
        }
        this.busy = true;
        try {
            const vault = await this.emergency.open(grant);
            if (this.grantId === grant.id) this.opened = { ...vault, grantId: grant.id, owner: grant.owner.name };
        } catch (e) {
            this.failure = e instanceof PinChangedError ? 'The key of this account differs from the one this device saw before. Nothing was opened.' : errorText(e);
        }
        this.busy = false;
    }

    private mine(grant: Grant): TemplateResult {
        const waiting = grant.status === 'requested';
        const open = grant.status === 'released';
        const detail = waiting ? `Asked for access. They get it on ${longDate(grant.availableAt ?? '')}.`
            : open ? 'Can read your passwords now.' : `Gets access ${days(grant.waitDays)} after asking, unless you refuse.`;

        return html`<op-list-row role="listitem" heading=${grant.contact.name} detail=${detail} ?attention=${waiting || open}>
            <span slot="status">${grant.contact.email}</span>
            ${waiting || open ? html`<op-button slot="actions" size="small" ?disabled=${this.busy} @click=${() => void this.run(() => this.emergency.refuse(grant.id), open ? 'Access taken back' : 'Request refused')}>${open ? 'Take access back' : 'Refuse'}</op-button>`
                : html`<op-button slot="actions" variant="quiet" size="small" @click=${() => { this.editing = this.editing === grant.id ? '' : grant.id; }}>Change wait</op-button>`}
            <op-button slot="actions" variant="danger" size="small" ?disabled=${this.busy} @click=${() => void this.removeGrant(grant, true)}>Remove</op-button>
            ${this.editing === grant.id && grant.status === 'ready' ? html`<form class="row-form" @submit=${(e: Event) => void this.changeWait(e, grant)}>
                <op-input name="waitDays" type="number" label="Waiting period in days" .value=${String(grant.waitDays)} required></op-input>
                <op-input name="password" type="password" label="Master password" autocomplete="current-password" required></op-input>
                <div class="actions"><op-button type="submit" ?disabled=${this.busy}>Save</op-button></div></form>` : nothing}
        </op-list-row>`;
    }

    private theirs(grant: Grant): TemplateResult {
        const detail = grant.status === 'released' ? 'Their passwords are open to you.'
            : grant.status === 'requested' ? `You asked for access. You get it on ${longDate(grant.availableAt ?? '')}, unless they refuse.`
                : `You can ask for access. The waiting period is ${days(grant.waitDays)}.`;

        return html`<op-list-row role="listitem" heading=${grant.owner.name} detail=${detail}>
            <span slot="status">${grant.owner.email}</span>
            ${grant.status === 'ready' ? html`<op-button slot="actions" size="small" ?disabled=${this.busy || this.off} @click=${() => void this.request(grant)}>Ask for access</op-button>` : nothing}
            ${grant.status === 'requested' ? html`<op-button slot="actions" variant="quiet" size="small" ?disabled=${this.busy} @click=${() => void this.run(() => this.emergency.cancel(grant.id), 'Request withdrawn')}>Withdraw</op-button>` : nothing}
            ${grant.status === 'released' ? html`<op-button slot="actions" size="small" ?disabled=${this.off} href=${`#/emergency/${grant.id}`}>Open vault</op-button>` : nothing}
            <op-button slot="actions" variant="danger" size="small" ?disabled=${this.busy} @click=${() => void this.removeGrant(grant, false)}>Remove</op-button>
        </op-list-row>`;
    }

    private addForm(): TemplateResult {
        const taken = new Set(this.granted.map((g) => g.contact.id));
        const free = this.people.filter((p) => !taken.has(p.id));
        if (this.granted.length >= MAX_CONTACTS) return html`<p class="muted">You have the maximum of ${MAX_CONTACTS} trusted contacts.</p>`;
        if (!free.length) return html`<p class="muted">A trusted contact needs an account on this server. There is nobody else to add.</p>`;
        const person = free.find((p) => p.id === this.chosen);

        return html`<form class="item-form" @submit=${(e: Event) => void this.add(e)}>
            <op-select label="Person" .value=${this.chosen} .options=${[{ value: '', label: 'Choose a person' }, ...free.map((p) => ({ value: p.id, label: `${p.name} (${p.email})` }))]}
                @op-change=${(e: CustomEvent<{ value: string }>) => { this.chosen = e.detail.value; }}></op-select>
            ${person ? html`<p>Their fingerprint: <span class="secret fingerprint">${person.fingerprint}</span></p>
                <p class="muted">Ask them in person or by phone to read it from their Emergency access page. This person gets everything, so do not skip this.</p>` : nothing}
            <op-checkbox name="compared">I compared this fingerprint with them.</op-checkbox>
            <op-input name="waitDays" type="number" label="Waiting period in days" hint=${`From 1 to ${MAX_WAIT_DAYS}. This is how long you have to refuse.`} .value=${String(DEFAULT_WAIT_DAYS)} required></op-input>
            <op-input name="password" type="password" label="Master password" autocomplete="current-password" required></op-input>
            <div class="actions"><op-button type="submit" ?disabled=${this.busy || this.off}>${this.busy ? 'Working...' : 'Add trusted contact'}</op-button></div>
        </form>`;
    }

    private field(item: Item, name: string, value: string): TemplateResult {
        const known = typeById(this.vault.types, item.type)?.fields.find((f) => f.name === name);
        const label = known?.label ?? name;
        // A field this app does not know is treated as a secret.
        const secret = known ? known.secret === true || known.otp === true : true;
        const key = `${item.id}:${name}`;
        const visible = !secret || this.shown.includes(key);

        return html`<op-data-row label=${label} ?long=${known?.type === 'textarea'}>
            <op-copyable label=${`Copy ${label}`} ?mono=${secret} @op-copy=${() => void copyText(value, label)}>${visible ? value : '••••••••'}</op-copyable>
            ${known?.otp ? html`<op-otp .value=${value}></op-otp>` : nothing}
            ${secret ? html`<op-button variant="quiet" size="small" @click=${() => { this.shown = visible ? this.shown.filter((k) => k !== key) : [...this.shown, key]; }}>${visible ? 'Hide' : 'Show'}</op-button>` : nothing}
        </op-data-row>`;
    }

    private renderVault(): TemplateResult {
        const opened = this.opened;

        return html`<div class="page">${pageHead(opened ? `The vault of ${opened.owner}` : 'Opening the vault', html`<op-button slot="action" variant="quiet" href="#/emergency">Close</op-button>`,
            'You can read and copy. Nothing here can be changed.')}
            ${this.failure ? html`<op-notice variant="error">${this.failure}</op-notice>` : nothing}
            ${!opened && !this.failure ? html`<p class="muted">Decrypting on this device.</p>` : nothing}
            ${opened?.unreadable ? html`<op-notice>${opened.unreadable === 1 ? '1 item' : `${opened.unreadable} items`} could not be read.</op-notice>` : nothing}
            ${opened ? html`<div role="list" class="rows">${opened.items.length ? opened.items.map((item) => html`<op-list-row role="listitem" heading=${item.name} detail=${typeById(this.vault.types, item.type)?.label ?? item.type}>
                <op-button slot="actions" variant="quiet" size="small" @click=${() => { this.selected = this.selected === item.id ? '' : item.id; this.shown = []; }}>${this.selected === item.id ? 'Close' : 'View'}</op-button>
                ${this.selected === item.id ? html`<div class="row-form">${Object.entries(item.fields).filter(([, value]) => value !== '').map(([name, value]) => this.field(item, name, value))}</div>` : nothing}
            </op-list-row>`) : html`<op-empty heading="This vault is empty."></op-empty>`}</div>` : nothing}
        </div>`;
    }

    protected render(): TemplateResult {
        if (this.grantId) return this.renderVault();

        return html`<div class="page">${pageHead('Emergency access', undefined, 'A trusted contact can read your passwords if something happens to you. You are told by e-mail and can refuse.')}
            ${this.off ? html`<op-notice>Emergency access is turned off on this server.</op-notice>` : nothing}
            ${this.failure ? html`<op-notice variant="error">${this.failure}</op-notice>` : nothing}
            <op-section heading="People you trust">
                <p class="muted">Put what is needed within days, such as funeral wishes, in a sharing group too. The waiting period may end too late for that.</p>
                <div role="list" class="rows">${this.loaded && !this.granted.length ? html`<op-empty heading="Nobody yet."></op-empty>` : this.granted.map((g) => this.mine(g))}</div>
                ${this.loaded ? this.addForm() : nothing}
            </op-section>
            <op-section heading="People who trust you">
                <p>Your fingerprint: <span class="secret fingerprint">${this.ownFingerprint}</span></p>
                <p class="muted">Whoever adds you asks you to read it to them.</p>
                <div role="list" class="rows">${this.loaded && !this.received.length ? html`<op-empty heading="Nobody yet."></op-empty>` : this.received.map((g) => this.theirs(g))}</div>
            </op-section>
        </div>`;
    }
}

customElements.define('op-emergency', OpEmergency);
