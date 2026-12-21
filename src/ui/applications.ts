import { html, nothing, type TemplateResult } from 'lit';
import '@ownpass/design-system';
import { errorText, pageHead } from '@ownpass/web-core/ui/common';
import { api } from '@ownpass/web-core/ui/context';
import { LightElement } from '@ownpass/web-core/ui/light';
import { toast } from '@ownpass/web-core/ui/toast';

interface Client {
    id: string;
    name: string;
    enabled: boolean;
}

/** The apps and extensions that may log in. Administrators only. */
export class OpApplications extends LightElement {
    static properties = { clients: { state: true }, error: { state: true } };

    declare clients: Client[];
    declare error: string;

    constructor() {
        super();
        this.clients = [];
        this.error = '';
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

    private async load(): Promise<void> {
        try {
            this.clients = await api.get<Client[]>('/v1/clients');
        } catch (e) {
            this.error = errorText(e);
        }
    }

    private async toggle(client: Client): Promise<void> {
        this.error = '';
        try {
            await api.send('PATCH', `/v1/clients/${client.id}`, { body: { enabled: !client.enabled } });
            toast(client.enabled ? 'Access removed' : 'Access allowed');
        } catch (e) {
            this.error = errorText(e);
        }
        await this.load();
    }

    protected render(): TemplateResult {
        return html`<div class="page">${pageHead('Applications', undefined, 'Apps and extensions that can log in to this server. Blocking one logs it out everywhere.')}
            ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
            <div role="list" class="rows">${this.clients.map((c) => html`<op-list-row role="listitem" heading=${c.name} detail=${c.id}>
                <span slot="status">${c.enabled ? 'Has access' : 'No access'}</span>
                ${c.id === 'control-panel' ? html`<span slot="actions" class="muted">In use now</span>`
                    : c.enabled ? html`<op-button slot="actions" variant="danger" size="small" @click=${() => void this.toggle(c)}>Remove access</op-button>`
                        : html`<op-button slot="actions" variant="quiet" size="small" @click=${() => void this.toggle(c)}>Allow access</op-button>`}
            </op-list-row>`)}</div></div>`;
    }
}

customElements.define('op-applications', OpApplications);
