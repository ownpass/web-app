import { html, LitElement, nothing, type TemplateResult } from 'lit';
import type { Group, Groups, Member, ReconcileReport } from '@ownpass/web-core/vault/groups';
import type { Person, Sharing } from '@ownpass/web-core/vault/sharing';
import type { Vault } from '@ownpass/web-core/vault/vault';
import '@ownpass/design-system';
import { confirmDialog } from './confirm';
import { pageHead } from '@ownpass/web-core/ui/common';
import { toast } from '@ownpass/web-core/ui/toast';

/** The sharing groups: make and change our own, and see the ones we are in. */
export class OpGroups extends LitElement {
    static properties = { groups: { attribute: false }, sharing: { attribute: false }, vault: { attribute: false }, groupId: { attribute: false }, people: { state: true }, failure: { state: true }, busy: { state: true } };

    declare groups: Groups;
    declare sharing: Sharing;
    declare vault: Vault;
    /** The group being edited, "new", or empty for the list. */
    declare groupId: string;
    declare people: Person[];
    declare failure: string;
    declare busy: boolean;
    onChanged: (report: ReconcileReport) => void = () => {};

    constructor() {
        super();
        this.groupId = '';
        this.people = [];
        this.failure = '';
        this.busy = false;
    }

    createRenderRoot(): this {
        return this;
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.sharing.loadDirectory().catch(() => undefined).then(() => this.sharing.search('')).then((people) => { this.people = people; });
    }

    private async change(work: () => Promise<ReconcileReport>, done: string): Promise<void> {
        this.failure = '';
        this.busy = true;
        try {
            this.onChanged(await work());
            toast(done);
            location.hash = '#/groups';
        } catch (e) {
            this.failure = e instanceof Error ? e.message : 'That did not work.';
        } finally {
            this.busy = false;
            this.requestUpdate();
        }
    }

    private submit(event: Event, group: Group | null): void {
        event.preventDefault();
        const data = new FormData(event.target as HTMLFormElement);
        const name = String(data.get('name') ?? '').trim();
        const members: Member[] = this.people.flatMap((p) => {
            const access = data.get(`access-${p.id}`);

            return access === 'view' || access === 'edit' ? [{ id: p.id, access }] : [];
        });
        void this.change(() => (group ? this.groups.save(group.id, name, members) : this.groups.create(name, members)), 'Group saved');
    }

    private async deleteGroup(group: Group): Promise<void> {
        const ok = await confirmDialog(`Delete the group "${group.name}"?`,
            'Members lose access to the items they only had through this group. They may have kept a copy of what they already saw. The items themselves stay.', 'Delete', true);
        if (ok) await this.change(() => this.groups.remove(group.id), 'Group deleted');
    }

    private nameOf(accountId: string): string {
        return accountId === this.vault.accountId ? 'You' : this.sharing.nameOf(accountId) ?? 'Another account';
    }

    protected render(): TemplateResult {
        const all = this.groups.list();
        if (this.groupId) {
            const group = all.find((g) => g.id === this.groupId && g.ownerId === this.vault.accountId) ?? null;
            if (group || this.groupId === 'new') return this.renderForm(group);
        }

        return html`<div class="page">${pageHead('Groups', html`<op-button slot="action" href="#/groups/new">New group</op-button>`, 'An item you put in a group is shared with everyone in it.')}
            <div role="list" class="rows">${all.length ? all.map((g) => html`<op-list-row role="listitem" heading=${g.name}
                detail=${[`${this.nameOf(g.ownerId)} (owner)`, ...g.members.map((m) => `${this.nameOf(m.id)} (${m.access === 'edit' ? 'can edit' : 'can view'})`)].join(', ')}>
                ${g.ownerId === this.vault.accountId ? html`<op-button slot="actions" variant="quiet" size="small" href=${`#/groups/${g.id}`}>Change</op-button>
                    <op-button slot="actions" variant="danger" size="small" ?disabled=${this.busy} @click=${() => void this.deleteGroup(g)}>Delete</op-button>` : nothing}
            </op-list-row>`) : html`<op-empty heading="No groups yet."></op-empty>`}</div>
            ${this.failure ? html`<op-notice variant="error">${this.failure}</op-notice>` : nothing}</div>`;
    }

    private renderForm(group: Group | null): TemplateResult {
        const access = (id: string) => group?.members.find((m) => m.id === id)?.access ?? '';
        const options = [{ value: '', label: 'Not a member' }, { value: 'view', label: 'Can view' }, { value: 'edit', label: 'Can edit' }];

        return html`<div class="page">${pageHead(group ? 'Change group' : 'New group', undefined, 'You are always a member. Members with "can edit" can change the items of the group. Only the owner of an item can delete it.')}
            <form class="item-form" @submit=${(e: Event) => this.submit(e, group)}>
                <op-input name="name" label="Name" required maxlength="100" .value=${group?.name ?? ''}></op-input>
                <div role="list" class="rows">${this.people.length ? this.people.map((p) => html`<op-list-row role="listitem" heading=${p.name} detail=${p.email}>
                    <op-select slot="actions" hide-label name=${`access-${p.id}`} label=${`Access of ${p.name}`} .value=${access(p.id)} .options=${options}></op-select>
                    <span class="secret fingerprint" title="Fingerprint of their key">${p.fingerprint}</span>
                </op-list-row>`) : html`<op-empty heading="Nobody else is on this server yet."></op-empty>`}</div>
                ${this.failure ? html`<op-notice variant="error">${this.failure}</op-notice>` : nothing}
                <div class="actions"><op-button variant="quiet" href="#/groups">Cancel</op-button><op-button type="submit" ?disabled=${this.busy}>${this.busy ? 'Saving...' : 'Save group'}</op-button></div>
            </form></div>`;
    }
}

customElements.define('op-groups', OpGroups);
