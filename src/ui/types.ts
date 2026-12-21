import { html, nothing, type TemplateResult } from 'lit';
import { ApiError } from '@ownpass/web-core/api/client';
import { builtinTypes, typeById, validateItemType, type ItemField, type ItemType } from '@ownpass/web-core/vault/itemTypes';
import { matchType } from '@ownpass/web-core/vault/typeHints';
import type { Vault } from '@ownpass/web-core/vault/vault';
import { typeIcon } from '@ownpass/web-core/ui/typeIcons';
import { errorText, pageHead } from '@ownpass/web-core/ui/common';
import { api } from '@ownpass/web-core/ui/context';
import { confirmDialog } from './confirm';
import '@ownpass/design-system';
import { LightElement } from '@ownpass/web-core/ui/light';
import { toast } from '@ownpass/web-core/ui/toast';

/** What a person picks for a field. Each kind stands for a set of flags (the mockup's `kinds`). */
const KINDS: Record<string, { label: string; flags: Partial<ItemField> }> = {
    text: { label: 'Text', flags: { copy: true } },
    secret: { label: 'Hidden text', flags: { secret: true } },
    password: { label: 'Password', flags: { secret: true, password: true } },
    code: { label: 'One-time code (MFA)', flags: { secret: true, otp: true } },
    expiry: { label: 'Expiry date', flags: { type: 'date', expires: true } },
    choice: { label: 'Choice list', flags: { copy: true } },
    format: { label: 'Barcode format', flags: { barcodeFormat: true, choices: ['Automatic', 'Code 128', 'EAN-13 or UPC-A', 'QR code'] } },
    barcode: { label: 'Barcode', flags: { barcode: true, copy: true } },
    url: { label: 'Website', flags: { type: 'url', open: true } },
    email: { label: 'E-mail address', flags: { type: 'email', copy: true } },
    longsecret: { label: 'Hidden long text', flags: { secret: true, type: 'textarea' } },
    date: { label: 'Date', flags: { type: 'date' } },
    long: { label: 'Long text', flags: { type: 'textarea', copy: true } },
};

const KIND_OPTIONS = Object.entries(KINDS).sort(([, a], [, b]) => a.label.localeCompare(b.label));

function kindOf(f: ItemField): string {
    return f.barcodeFormat ? 'format' : f.expires ? 'expiry' : f.choices ? 'choice' : f.barcode ? 'barcode' : f.secret && f.type === 'textarea' ? 'longsecret'
        : f.password ? 'password' : f.otp ? 'code' : f.secret ? 'secret' : f.type === 'url' ? 'url' : f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : f.type === 'textarea' ? 'long' : 'text';
}

interface DraftField {
    name: string;
    label: string;
    kind: string;
    optional: boolean;
    primary: boolean;
    choices: string;
}

interface Draft {
    id: string;
    isNew: boolean;
    label: string;
    plural?: string;
    subtitle: string;
    fields: DraftField[];
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 32).replace(/-$/, '') || 'type';

/** Item types: the list, and the editor for administrators. */
export class OpTypes extends LightElement {
    static properties = { vault: { attribute: false }, typeId: {}, source: {}, query: { state: true }, draft: { state: true }, serverIds: { state: true }, error: { state: true }, busy: { state: true } };

    declare vault: Vault;
    declare typeId: string;
    declare source: string;
    declare query: string;
    declare draft: Draft | null;
    declare serverIds: Set<string>;
    declare error: string;
    declare busy: boolean;
    private loadedFor = '';

    constructor() {
        super();
        this.typeId = '';
        this.source = '';
        this.query = '';
        this.draft = null;
        this.serverIds = new Set();
        this.error = '';
        this.busy = false;
    }

    connectedCallback(): void {
        super.connectedCallback();
        void this.loadServerList();
    }

    private async loadServerList(): Promise<void> {
        try {
            const raw = await api.get<unknown[]>('/v1/item-types');
            this.serverIds = new Set(raw.map((r) => validateItemType(r)?.id).filter((id): id is string => id !== undefined));
        } catch (e) {
            this.error = errorText(e);
        }
    }

    protected willUpdate(): void {
        const key = `${this.typeId}|${this.source}`;
        if (key === this.loadedFor) return;
        this.loadedFor = key;
        this.error = '';
        this.draft = this.typeId === '' ? null : this.makeDraft();
    }

    private makeDraft(): Draft | null {
        const base = this.typeId === 'new' ? (this.source ? typeById(this.vault.types, this.source) : undefined) : typeById(this.vault.types, this.typeId);
        if (this.typeId !== 'new' && !base) return null;
        const fields: DraftField[] = (base?.fields ?? [{ name: 'field1', label: '', primary: true } as ItemField]).map((f) => ({
            name: f.name, label: f.label, kind: kindOf(f), optional: f.optional === true, primary: f.primary === true, choices: (f.choices ?? []).join(', '),
        }));
        const copy = this.typeId === 'new';

        return {
            id: copy ? '' : this.typeId, isNew: copy, label: copy && base ? `${base.label} (copy)` : base?.label ?? '', plural: copy ? undefined : base?.plural,
            subtitle: base?.subtitle ?? '', fields,
        };
    }

    // ---- Building and checking the definition

    private uniqueId(label: string): string {
        const taken = new Set(this.vault.types.map((t) => t.id));
        const base = slug(label);
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 29)}-${n}`;

        return id;
    }

    private fieldName(label: string, used: Set<string>): string {
        const words = label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
        let name = words.map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join('').replace(/^[^a-z]+/, '').slice(0, 28) || 'field';
        for (let n = 2; used.has(name); n++) name = `${name.slice(0, 28)}${n}`;

        return name;
    }

    private definition(draft: Draft): ItemType {
        const used = new Set<string>();
        const fields: ItemField[] = draft.fields.map((f) => {
            const kept = /^[a-z][A-Za-z0-9_]{0,31}$/.test(f.name) && !used.has(f.name) && (!draft.isNew || draft.fields.filter((o) => o.name === f.name).length === 1);
            const name = kept && !(draft.isNew && /^field\d*$/.test(f.name)) ? f.name : this.fieldName(f.label, used);
            used.add(name);
            const choices = f.choices.split(',').map((c) => c.trim()).filter((c, i, all) => c && all.indexOf(c) === i);
            const flags = KINDS[f.kind]?.flags ?? {};

            return { name, label: f.label.trim(), ...flags, ...(f.kind === 'choice' ? { choices } : {}), ...(f.optional ? { optional: true } : {}), ...(f.primary ? { primary: true } : {}) };
        });
        const subtitleIndex = draft.fields.findIndex((f) => f.name === draft.subtitle);
        const subtitleField = subtitleIndex >= 0 ? fields[subtitleIndex] : undefined;

        return {
            id: draft.isNew ? this.uniqueId(draft.label) : draft.id, label: draft.label.trim(), ...(draft.plural ? { plural: draft.plural } : {}),
            ...(subtitleField && !subtitleField.secret && subtitleField.type !== 'textarea' ? { subtitle: subtitleField.name } : {}), fields,
        };
    }

    private problem(draft: Draft): string {
        const labels = draft.fields.map((f) => f.label.trim().toLowerCase());
        const main = draft.fields.find((f) => f.primary);
        const clash = this.vault.types.some((t) => t.id !== draft.id && t.label.toLowerCase() === draft.label.trim().toLowerCase());
        if (!draft.label.trim()) return 'Give the type a name.';
        if (clash) return 'Another type already has that name. Choose a different one.';
        if (labels.includes('')) return 'Give every field a name.';
        if (labels.some((l, i) => labels.indexOf(l) !== i)) return 'Two fields have the same name. Rename one.';
        if (draft.fields.some((f) => f.kind === 'choice' && f.choices.split(',').filter((c) => c.trim()).length < 2)) return 'Give every choice list at least two choices, separated by commas.';
        if (!main) return 'Choose the main field.';
        if (main.optional) return 'The main field cannot be optional.';

        return '';
    }

    private async save(event: Event): Promise<void> {
        event.preventDefault();
        const draft = this.draft;
        if (!draft) return;
        const problem = this.problem(draft);
        if (problem) {
            this.error = problem;

            return;
        }
        const definition = this.definition(draft);
        const valid = validateItemType(definition);
        if (!valid) {
            this.error = 'This type is not valid. Check the names and choices.';

            return;
        }
        this.busy = true;
        this.error = '';
        try {
            if (draft.isNew || !this.serverIds.has(draft.id)) await api.post('/v1/item-types', valid);
            else await api.send('PUT', `/v1/item-types/${draft.id}`, { body: valid });
            await this.vault.loadTypes();
            toast('Type saved');
            location.hash = '#/types';
        } catch (e) {
            this.error = e instanceof ApiError && e.status === 409 ? 'A type with that name exists already.' : errorText(e);
        } finally {
            this.busy = false;
        }
    }

    private async deleteType(id: string): Promise<void> {
        const builtin = builtinTypes().some((t) => t.id === id);
        const ok = await confirmDialog(builtin ? 'Go back to the built-in type?' : 'Delete this type?',
            builtin ? 'The changes you made to this type are removed.' : 'Items of this type stay as they are, and show with a plain layout until a type with the same id returns.', builtin ? 'Go back' : 'Delete', true);
        if (!ok) return;
        try {
            await api.send('DELETE', `/v1/item-types/${id}`);
            await this.vault.loadTypes();
            await this.loadServerList();
            toast(builtin ? 'Restored' : 'Type deleted');
            location.hash = '#/types';
        } catch (e) {
            this.error = errorText(e);
        }
    }

    // ---- Rendering

    private touch(change: () => void): void {
        change();
        this.requestUpdate();
    }

    private move(from: number, step: number): void {
        const fields = this.draft?.fields;
        if (!fields) return;
        this.touch(() => { fields.splice(from + step, 0, ...fields.splice(from, 1)); });
    }

    private renderList(): TemplateResult {
        const builtin = new Set(builtinTypes().map((t) => t.id));
        const used = (id: string) => [...this.vault.items.values()].filter((i) => i.type === id).length;
        const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
        const types = [...this.vault.types].sort((a, b) => a.label.localeCompare(b.label)).filter((t) => matchType(t, words).matches);
        const card = (t: ItemType) => {
            const via = words.length ? matchType(t, words).via : null;
            const status = builtin.has(t.id) ? (this.serverIds.has(t.id) ? 'Changed' : 'Built in') : 'Custom';
            const count = used(t.id);

            return html`<li><op-type-card typeId=${t.id} heading=${t.label} icon=${t.id} href=${`#/types/${t.id}`} via=${via ?? ''}>${via ? nothing : t.fields.slice(0, 4).map((f) => f.label).join(', ')}
                <br>${status}, ${count === 1 ? '1 item' : `${count} items`}</op-type-card></li>`;
        };
        const group = (title: string, list: ItemType[]) => (list.length ? html`<op-section heading=${title}><ul class="type-grid">${list.map(card)}</ul></op-section>` : nothing);
        const custom = types.filter((t) => !builtin.has(t.id) || this.serverIds.has(t.id));
        const standard = types.filter((t) => builtin.has(t.id) && !this.serverIds.has(t.id));

        return html`<div class="page">${pageHead('Item types', html`<op-button slot="action" href="#/types/new">New type</op-button>`, 'A type decides which fields an item has. Everyone on this server can use them. Only your own items are counted.')}
            <op-input type="search" search class="type-search" label="Search types" hide-label placeholder="Search types" autocomplete="off" .value=${this.query}
                @op-input=${(e: CustomEvent<{ value: string }>) => { this.query = e.detail.value; }}></op-input>
            ${group('Custom and changed', custom)}${group('Built in', standard)}
            ${types.length ? nothing : html`<op-empty heading="No type matches"><op-button slot="action" href="#/types/new">Create a new type</op-button></op-empty>`}</div>`;
    }

    private renderField(draft: Draft, f: DraftField, i: number): TemplateResult {
        return html`<div class="field-row" role="listitem">
            <op-input class="f-label" hide-label label=${`Name of field ${i + 1}`} placeholder="Field name" .value=${f.label}
                @op-input=${(e: CustomEvent<{ value: string }>) => this.touch(() => { f.label = e.detail.value; })}></op-input>
            <op-select class="f-kind" hide-label label=${`Kind of field ${i + 1}`} .value=${f.kind} .options=${KIND_OPTIONS.map(([value, k]) => ({ value, label: k.label }))}
                @op-change=${(e: CustomEvent<{ value: string }>) => this.touch(() => { f.kind = e.detail.value; })}></op-select>
            ${f.kind === 'choice' ? html`<op-input class="choices" hide-label label=${`Choices of field ${i + 1}`} placeholder="Choices, separated by commas, for example Hotel, Flight, Rental car" .value=${f.choices}
                @op-input=${(e: CustomEvent<{ value: string }>) => this.touch(() => { f.choices = e.detail.value; })}></op-input>` : nothing}
            <div class="f-flags">
                <op-radio name="primary" value=${String(i)} ?checked=${f.primary} @op-change=${() => this.touch(() => { for (const o of draft.fields) o.primary = o === f; f.optional = false; })}>Main</op-radio>
                <op-checkbox ?checked=${f.primary || !f.optional} ?disabled=${f.primary} @op-change=${(e: CustomEvent<{ checked: boolean }>) => this.touch(() => { f.optional = !e.detail.checked; })}>Required</op-checkbox>
            </div>
            <div class="f-moves">
                <op-button variant="quiet" size="small" ?disabled=${i === 0} @click=${() => this.move(i, -1)}>Up</op-button>
                <op-button variant="quiet" size="small" ?disabled=${i === draft.fields.length - 1} @click=${() => this.move(i, 1)}>Down</op-button>
                <op-button variant="danger" size="small" ?disabled=${draft.fields.length < 2} @click=${() => this.touch(() => { draft.fields.splice(i, 1); })}>Remove</op-button>
            </div></div>`;
    }

    private renderEditor(draft: Draft): TemplateResult {
        const subtitleChoices = draft.fields.filter((f) => !['secret', 'password', 'code', 'longsecret', 'long'].includes(f.kind));
        const canRemove = !draft.isNew && (this.serverIds.has(draft.id));
        const builtin = builtinTypes().some((t) => t.id === draft.id);

        return html`<div class="page">${pageHead(draft.isNew ? 'New type' : 'Edit type')}
            <form id="type-editor" class="item-form" novalidate @submit=${(e: Event) => void this.save(e)}>
                <op-input label="Type name" .value=${draft.label} @op-input=${(e: CustomEvent<{ value: string }>) => this.touch(() => { draft.label = e.detail.value; })}></op-input>
                <op-section heading="Fields" description=${`Every item also has a name. Enter copies the main field.${builtin ? ' Hidden fields of a built-in type stay hidden, whatever you choose.' : ''}`}>
                    <div role="list" class="field-list">${draft.fields.map((f, i) => this.renderField(draft, f, i))}</div>
                    <op-button variant="quiet" ?disabled=${draft.fields.length >= 40} @click=${() => this.touch(() => { draft.fields.push({ name: `field${draft.fields.length + 1}`, label: '', kind: 'text', optional: true, primary: false, choices: '' }); })}>Add field</op-button>
                </op-section>
                <op-select label="Second line in the list" hint="Each item in the list shows its name with a smaller line below it. For a login that line is the username. Hidden fields and long text cannot be used."
                    .value=${draft.subtitle} .options=${[{ value: '', label: 'Type name, for example "Login"' }, ...subtitleChoices.map((f) => ({ value: f.name, label: f.label || 'Unnamed field' }))]}
                    @op-change=${(e: CustomEvent<{ value: string }>) => this.touch(() => { draft.subtitle = e.detail.value; })}></op-select>
                ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
                <div class="actions"><op-button type="submit" ?disabled=${this.busy}>Save type</op-button><op-button variant="quiet" href="#/types">Cancel</op-button>
                    ${canRemove ? html`<op-button class="end" variant="danger" @click=${() => void this.deleteType(draft.id)}>${builtin ? 'Go back to built-in' : 'Delete type'}</op-button>` : nothing}</div>
            </form></div>`;
    }

    protected render(): TemplateResult {
        if (this.typeId === '') return this.renderList();

        return this.draft ? this.renderEditor(this.draft) : html`<div class="page"><op-empty heading="That type does not exist."><op-button slot="action" href="#/types">Back to item types</op-button></op-empty></div>`;
    }
}

customElements.define('op-types', OpTypes);
