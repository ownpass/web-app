import { html, nothing, type TemplateResult } from 'lit';
import type { Device } from '@ownpass/web-core/api/types';
import { errorText, formValues, longDate, pageHead } from '@ownpass/web-core/ui/common';
import { api } from '@ownpass/web-core/ui/context';
import { confirmDialog } from './confirm';
import '@ownpass/design-system';
import { LightElement } from '@ownpass/web-core/ui/light';
import { toast } from '@ownpass/web-core/ui/toast';

/** The devices that may log in to this account. */
export class OpDevices extends LightElement {
    static properties = { devices: { state: true }, entering: { state: true }, error: { state: true }, loaded: { state: true } };

    declare devices: Device[];
    declare entering: string;
    declare error: string;
    declare loaded: boolean;

    constructor() {
        super();
        this.devices = [];
        this.entering = '';
        this.error = '';
        this.loaded = false;
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

    private async load(): Promise<void> {
        try {
            this.devices = await api.get<Device[]>('/v1/devices');
        } catch (e) {
            this.error = errorText(e);
        }
        this.loaded = true;
    }

    private async forget(device: Device): Promise<void> {
        if (!await confirmDialog(`Forget ${device.name}?`, 'It is logged out now, and needs a new code by e-mail before it can log in again.', 'Forget', true)) return;
        try {
            await api.send('DELETE', `/v1/devices/${device.id}`);
            toast('Device forgotten');
        } catch (e) {
            this.error = errorText(e);
        }
        await this.load();
    }

    private async activate(event: Event, device: Device): Promise<void> {
        const { code } = formValues(event);
        this.error = '';
        try {
            await api.post(`/v1/devices/${device.id}/activate`, { code: (code ?? '').trim() });
            this.entering = '';
            toast('Device activated');
        } catch (e) {
            this.error = errorText(e);
        }
        await this.load();
    }

    private async resend(device: Device): Promise<void> {
        try {
            await api.post(`/v1/devices/${device.id}/code`);
            toast('A new code is on its way');
        } catch (e) {
            this.error = errorText(e);
        }
    }

    private line(device: Device): TemplateResult {
        const open = this.entering === device.id;

        return html`<op-list-row role="listitem" heading=${device.name} ?attention=${!device.active}
            detail=${`${device.clientId}, added ${longDate(device.createdAt)}${device.lastSeenAt ? `, last seen ${longDate(device.lastSeenAt)}` : ''}`}>
            <span slot="status">${device.active ? 'Active' : 'Waiting for code'}</span>
            ${device.current ? html`<span slot="actions" class="muted">This device</span>` : html`
                ${device.active ? nothing : html`<op-button slot="actions" variant="quiet" size="small" @click=${() => { this.entering = open ? '' : device.id; }}>Enter code</op-button>`}
                <op-button slot="actions" variant="danger" size="small" @click=${() => void this.forget(device)}>Forget</op-button>`}
            ${open ? html`<form class="row-form" @submit=${(e: Event) => void this.activate(e, device)}>
                <op-input name="code" label="Activation code from the e-mail" autocomplete="one-time-code" required></op-input>
                <div class="actions"><op-button type="submit">Activate device</op-button><op-button variant="quiet" @click=${() => void this.resend(device)}>Send a new code</op-button></div></form>` : nothing}
        </op-list-row>`;
    }

    protected render(): TemplateResult {
        return html`<div class="page">${pageHead('Devices', undefined, 'Devices that may log in to your account.')}
            ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
            <div role="list" class="rows">${this.loaded && !this.devices.length ? html`<op-empty heading="No devices."></op-empty>` : this.devices.map((d) => this.line(d))}</div></div>`;
    }
}

customElements.define('op-devices', OpDevices);
