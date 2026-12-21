import { html, render, type TemplateResult } from 'lit';
import '@ownpass/design-system';

/** Asks a question in a modal dialog. Resolves true when the person confirms. */
export function confirmDialog(title: string, body: string | TemplateResult, label: string, danger = false): Promise<boolean> {
    const host = document.createElement('div');
    document.body.append(host);

    return new Promise((resolve) => {
        const close = (answer: boolean) => {
            render(html`<op-dialog heading=${title}></op-dialog>`, host);
            window.setTimeout(() => host.remove(), 0);
            resolve(answer);
        };
        render(html`<op-dialog open heading=${title} @op-close=${() => close(false)}>${body}
            <op-button slot="actions" variant="quiet" @click=${() => close(false)}>Cancel</op-button>
            <op-button slot="actions" variant=${danger ? 'danger' : 'primary'} @click=${() => close(true)}>${label}</op-button></op-dialog>`, host);
    });
}
