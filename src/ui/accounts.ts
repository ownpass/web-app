import { html, nothing, type TemplateResult } from 'lit';
import { errorText, formValues, pageHead } from '@ownpass/web-core/ui/common';
import { api, state } from '@ownpass/web-core/ui/context';
import { confirmDialog } from './confirm';
import '@ownpass/design-system';
import { LightElement } from '@ownpass/web-core/ui/light';
import { toast } from '@ownpass/web-core/ui/toast';

interface Summary {
    id: string;
    name: string;
    email: string;
    role: 'user' | 'admin';
    status: 'active' | 'invited' | 'inactive';
}

const statusText = { active: 'Active', invited: 'Invited', inactive: 'Deactivated' };

/** Accounts and invitations. Administrators only. */
export class OpAccounts extends LightElement {
    static properties = { accounts: { state: true }, error: { state: true }, busy: { state: true }, view: {} };

    declare accounts: Summary[];
    declare error: string;
    declare busy: boolean;
    declare view: 'list' | 'invite';

    constructor() {
        super();
        this.accounts = [];
        this.error = '';
        this.busy = false;
        this.view = 'list';
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

    private async load(): Promise<void> {
        const all: Summary[] = [];
        let cursor: string | null = null;
        try {
            do {
                const page: { items: Summary[]; nextCursor?: string | null } = await api.get('/v1/accounts', { query: { limit: '100', ...(cursor ? { cursor } : {}) } });
                all.push(...page.items);
                cursor = page.nextCursor ?? null;
            } while (cursor);
            this.accounts = all;
        } catch (e) {
            this.error = errorText(e);
        }
    }

    private async act(work: () => Promise<unknown>, done: string): Promise<void> {
        this.error = '';
        try {
            await work();
            toast(done);
        } catch (e) {
            this.error = errorText(e);
        }
        await this.load();
    }

    private async deactivate(a: Summary): Promise<void> {
        if (await confirmDialog(`Deactivate ${a.name}?`, 'They are logged out and cannot log in. Their items stay as they are, and nobody can read them. Items shared with them or by them cannot be reached until the account is active again.', 'Deactivate', true)) {
            await this.act(() => api.post(`/v1/accounts/${a.id}/deactivate`), 'Account deactivated');
        }
    }

    private async invite(event: Event): Promise<void> {
        const v = formValues(event);
        this.busy = true;
        this.error = '';
        try {
            await api.post('/v1/invitations', { name: (v.name ?? '').trim(), email: (v.email ?? '').trim(), role: v.role === 'admin' ? 'admin' : 'user' });
            toast('Invitation sent');
            location.hash = '#/accounts';
        } catch (e) {
            this.error = errorText(e);
        } finally {
            this.busy = false;
        }
    }

    private line(a: Summary): TemplateResult {
        const me = state.unlocked?.account.id === a.id;
        const actions = me ? html`<span slot="actions" class="muted">You</span>` : a.status === 'active' ? html`
            <op-select slot="actions" hide-label label=${`Role of ${a.name}`} .value=${a.role} .options=${[{ value: 'user', label: 'User' }, { value: 'admin', label: 'Administrator' }]}
                @op-change=${(e: CustomEvent<{ value: string }>) => { if (e.detail.value !== a.role) void this.act(() => api.send('PATCH', `/v1/accounts/${a.id}`, { body: { role: e.detail.value } }), 'Role changed'); }}></op-select>
            <op-button slot="actions" variant="danger" size="small" @click=${() => void this.deactivate(a)}>Deactivate</op-button>`
            : a.status === 'inactive' ? html`<op-button slot="actions" variant="quiet" size="small" @click=${() => void this.act(() => api.post(`/v1/accounts/${a.id}/activate`), 'Account activated')}>Activate</op-button>`
                : html`<op-button slot="actions" variant="quiet" size="small" @click=${() => void this.act(() => api.post(`/v1/invitations/${a.id}/resend`), 'Invitation sent again')}>Send invite again</op-button>
                    <op-button slot="actions" variant="danger" size="small" @click=${() => void this.act(() => api.send('DELETE', `/v1/invitations/${a.id}`), 'Invitation cancelled')}>Cancel</op-button>`;

        return html`<op-list-row role="listitem" heading=${a.name} detail=${`${a.email}${a.role === 'admin' ? ', administrator' : ''}`} ?attention=${a.status === 'invited'}>
            <span slot="status">${statusText[a.status]}</span>${actions}</op-list-row>`;
    }

    protected render(): TemplateResult {
        if (this.view === 'invite') {
            return html`<div class="page">${pageHead('Invite someone', undefined, 'They get an e-mail with a link to set up their account.')}
                <form class="item-form" @submit=${(e: Event) => void this.invite(e)}>
                    <op-input name="name" label="Name" required maxlength="100"></op-input>
                    <op-input name="email" type="email" label="E-mail address" required></op-input>
                    <op-select name="role" label="Role" value="user" .options=${[{ value: 'user', label: 'User' }, { value: 'admin', label: 'Administrator' }]}></op-select>
                    ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
                    <div class="actions"><op-button variant="quiet" href="#/accounts">Cancel</op-button><op-button type="submit" ?disabled=${this.busy}>Send invite</op-button></div></form></div>`;
        }

        return html`<div class="page">${pageHead('Accounts', html`<op-button slot="action" href="#/invite">Invite someone</op-button>`)}
            ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
            <div role="list" class="rows">${this.accounts.map((a) => this.line(a))}</div></div>`;
    }
}

customElements.define('op-accounts', OpAccounts);
