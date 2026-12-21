import { html, LitElement, type TemplateResult } from 'lit';
import '@ownpass/design-system';
import { totpCode } from '@ownpass/web-core/vault/totp';

/** The current one-time code made from a setup key. The key itself is never put on the page. */
export class OpOtp extends LitElement {
    static properties = { value: {}, code: { state: true }, left: { state: true }, invalid: { state: true } };

    declare value: string;
    declare code: string;
    declare left: number;
    declare invalid: boolean;
    private timer: number | undefined;

    constructor() {
        super();
        this.value = '';
        this.code = '';
        this.left = 0;
        this.invalid = false;
    }

    createRenderRoot(): this {
        return this;
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.tick();
        this.timer = window.setInterval(() => void this.tick(), 1000);
    }

    disconnectedCallback(): void {
        window.clearInterval(this.timer);
        super.disconnectedCallback();
    }

    private async tick(): Promise<void> {
        const now = await totpCode(this.value, Date.now());
        this.invalid = now === null;
        this.code = now?.code ?? '';
        this.left = now?.left ?? 0;
    }

    protected render(): TemplateResult {
        return html`<op-otp-code .code=${this.code} .left=${this.left} ?invalid=${this.invalid}></op-otp-code>`;
    }
}

customElements.define('op-otp', OpOtp);
