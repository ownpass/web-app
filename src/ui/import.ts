import { html, nothing, type TemplateResult } from 'lit';
import { MAX_FILE_BYTES, readImportFile } from '@ownpass/web-core/vault/import/read';
import { planImport, runImport, type ImportPlan, type ImportResult } from '@ownpass/web-core/vault/import/run';
import { count, type ImportFile } from '@ownpass/web-core/vault/import/types';
import { typeById } from '@ownpass/web-core/vault/itemTypes';
import type { Folders } from '@ownpass/web-core/vault/folders';
import type { Vault } from '@ownpass/web-core/vault/vault';
import { errorText } from '@ownpass/web-core/ui/common';
import { state } from '@ownpass/web-core/ui/context';
import { LightElement } from '@ownpass/web-core/ui/light';
import '@ownpass/design-system';
import { typeIcon } from '@ownpass/web-core/ui/typeIcons';

const SOURCES = [
    { name: 'OwnPass', mark: 'O', from: 'Export data, in your account menu', file: 'JSON' },
    { name: 'LastPass', mark: 'L', from: 'Advanced options, then Export', file: 'CSV' },
    { name: 'Proton Pass', mark: 'P', from: 'Settings, Export, without encryption', file: 'ZIP or CSV' },
];

const STEPS = ['Choose a file', 'Check', 'Done'];



/** Brings items from a file into the vault. The file is read here and never sent anywhere. */
export class OpImport extends LightElement {
    static properties = {
        file: { state: true }, filename: { state: true }, plan: { state: true }, result: { state: true }, done: { state: true }, busy: { state: true }, error: { state: true },
    };

    declare vault: Vault;
    declare folders: Folders;
    declare file: ImportFile | null;
    declare filename: string;
    declare plan: ImportPlan | null;
    declare result: ImportResult | null;
    /** How many items have been written, while an import runs. */
    declare done: number;
    declare busy: boolean;
    declare error: string;
    onImported: () => void = () => {};

    constructor() {
        super();
        this.reset();
    }

    private reset(): void {
        this.file = null;
        this.filename = '';
        this.plan = null;
        this.result = null;
        this.done = 0;
        this.busy = false;
        this.error = '';
    }

    private async read(chosen: File): Promise<void> {
        this.reset();
        this.busy = true;
        try {
            if (chosen.size > MAX_FILE_BYTES) throw new Error('This file is too large to be an export of passwords.');
            const file = await readImportFile(new Uint8Array(await chosen.arrayBuffer()));
            // Compare with what is on the server now, not with what was there when this device last looked.
            await this.vault.sync();
            await this.folders.load();
            this.plan = planImport(file.items, this.vault.items.values());
            this.file = file;
            this.filename = chosen.name;
        } catch (e) {
            this.error = errorText(e);
        } finally {
            this.busy = false;
        }
    }

    private async start(): Promise<void> {
        const session = state.unlocked;
        if (!this.plan || this.busy) return;
        this.busy = true;
        try {
            this.result = await runImport(this.vault, this.plan.add, {
                unlocked: () => session !== null && state.unlocked === session,
                onProgress: (done) => { this.done = done; },
                folders: this.folders.available ? this.folders : undefined,
            });
            this.onImported();
        } finally {
            this.busy = false;
        }
    }

    protected render(): TemplateResult {
        if (this.result) return html`${this.steps(2)}${this.renderResult(this.result)}`;
        if (this.file && this.plan) return html`${this.steps(1)}${this.renderPlan(this.file, this.plan)}`;

        return html`${this.steps(0)}
            <op-drop-zone accept=".json,.csv,.zip" @op-files=${(e: CustomEvent<{ files: File[] }>) => { const f = e.detail.files[0]; if (f && !this.busy) void this.read(f); }}>
                ${this.busy ? 'Reading the file...' : 'Drop your file here'}<span slot="hint">JSON, CSV or ZIP</span></op-drop-zone>
            ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
            <p class="muted">The file is read on this device. Each item is encrypted before it is sent.</p>
            <op-section heading="Where to get your file"><div role="list">${SOURCES.map((s) => html`<op-list-row role="listitem" heading=${s.name} detail=${s.from}>
                <span slot="icon">${s.mark}</span><span slot="status">${s.file}</span></op-list-row>`)}</div></op-section>`;
    }

    private steps(current: number): TemplateResult {
        return html`<op-steps .steps=${STEPS} current=${current}></op-steps>`;
    }

    private renderPlan(file: ImportFile, plan: ImportPlan): TemplateResult {
        const types = new Map<string, number>();
        for (const item of plan.add) types.set(item.type, (types.get(item.type) ?? 0) + 1);
        const unknown = [...types.keys()].filter((id) => !typeById(this.vault.types, id));
        const notes = [
            ...(plan.duplicates ? [`${count(plan.duplicates, 'item')} already in your vault will be skipped.`] : []),
            ...(plan.tooLarge.length ? [`Too large to store, so left out: ${plan.tooLarge.join(', ')}.`] : []),
            ...(unknown.length ? [`This server has no item type called ${unknown.join(', ')}. Those items are imported, and an administrator can add the type later.`] : []),
            ...file.warnings,
        ];

        return html`<div class="plan"><op-stat look="plate" value=${String(plan.add.length)}>
                <strong>${plan.add.length ? `${plan.add.length === 1 ? 'item' : 'items'} ready to import` : 'Nothing to add'}</strong><br>${this.filename} \u00b7 ${file.source}</op-stat>
            ${types.size ? html`<div class="counts">${[...types].sort(([, a], [, b]) => b - a).map(([id, n]) => {
                const type = typeById(this.vault.types, id);

                return html`<op-stat value=${String(n)}><span slot="icon">${typeIcon(id)}</span>${(n === 1 ? type?.label : type?.plural ?? type?.label) ?? id}</op-stat>`;
            })}</div>` : nothing}
            ${notes.length ? html`<op-section heading="Good to know"><ul class="notes">${notes.map((note) => html`<li>${note}</li>`)}</ul></op-section>` : nothing}
            ${this.busy ? html`<op-progress label="Import progress" max=${plan.add.length} value=${this.done}>Importing ${this.done} of ${plan.add.length}. Keep this page open.</op-progress>` : nothing}
            <div class="actions">
                ${plan.add.length ? html`<op-button ?disabled=${this.busy} @click=${() => void this.start()}>${this.busy ? 'Working...' : `Import ${count(plan.add.length, 'item')}`}</op-button>` : nothing}
                <op-button variant="quiet" ?disabled=${this.busy} @click=${() => this.reset()}>Choose another file</op-button></div></div>`;
    }

    private renderResult(result: ImportResult): TemplateResult {
        const complete = !result.failed.length && !result.remaining;

        return html`<div class="plan"><op-outcome heading=${`${count(result.added, 'item')} imported`} status=${complete ? 'done' : 'partial'}>
                ${complete ? 'Everything is encrypted and in your vault.' : 'Choose the same file again to add what is missing. Items already imported are skipped.'}
                <op-button slot="action" href="#/items">Show items</op-button><op-button slot="action" variant="quiet" @click=${() => this.reset()}>Import another file</op-button></op-outcome>
            ${result.failed.length ? html`<op-notice variant="error">Not saved: ${result.failed.map((f) => f.name).join(', ')}. ${errorText(result.failed[0]?.error)}</op-notice>` : nothing}
            ${result.unfiled ? html`<op-notice variant="warning">Some items could not be put in their folders. You can move them from the item page.</op-notice>` : nothing}
            ${result.remaining ? html`<op-notice variant="error">The import stopped with ${count(result.remaining, 'item')} still to do.</op-notice>` : nothing}
            <op-notice variant="warning"><strong>Delete the file you imported.</strong> It holds your passwords in readable form.</op-notice></div>`;
    }
}

customElements.define('op-import', OpImport);
