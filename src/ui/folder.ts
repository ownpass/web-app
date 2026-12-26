import { html, nothing, type TemplateResult } from 'lit';
import { MAX_FOLDER_NAME, type Folders } from '@ownpass/web-core/vault/folders';
import { errorText } from '@ownpass/web-core/ui/common';
import { LightElement } from '@ownpass/web-core/ui/light';
import { toast } from '@ownpass/web-core/ui/toast';
import '@ownpass/design-system';
import { confirmDialog } from './confirm';

export const folderIcon = html`<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 5.5h5l2 2h8v8h-15z"/></svg>`;

/** The choices of a folder drop-down: the root, then every folder by its path. The root is "root", as op-select has no empty value. */
export const folderOptions = (folders: Folders, without: ReadonlySet<string> = new Set()) => [
    { value: 'root', label: 'No folder' },
    ...folders.tree().filter((f) => !without.has(f.id)).map((f) => ({ value: f.id, label: folders.path(f.id).map((p) => p.name).join(' / ') })),
];

/** The page that makes a folder, or renames, moves and deletes one. */
export class OpFolder extends LightElement {
    static properties = { folderId: {}, parentId: {}, busy: { state: true }, error: { state: true } };

    declare folders: Folders;
    /** "new" for a folder that does not exist yet. */
    declare folderId: string;
    /** Where a new folder starts out, null for the top. */
    declare parentId: string | null;
    declare busy: boolean;
    declare error: string;
    /** Called with the folder to show next, null for all items. */
    onDone: (folderId: string | null) => void = () => {};

    constructor() {
        super();
        this.busy = false;
        this.error = '';
    }

    private async run(work: () => Promise<string | null>, done: string): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.error = '';
        try {
            const next = await work();
            toast(done);
            this.onDone(next);
        } catch (e) {
            this.error = errorText(e);
        } finally {
            this.busy = false;
        }
    }

    private save(event: Event): void {
        event.preventDefault();
        const data = new FormData(event.target as HTMLFormElement);
        const name = String(data.get('name') ?? '');
        const chosen = String(data.get('parent') ?? 'root');
        const parent = chosen === 'root' ? null : chosen;
        const id = this.folderId;
        void this.run(async () => {
            if (id === 'new') return this.folders.create(name, parent);
            await this.folders.update(id, name, parent);

            return id;
        }, 'Folder saved');
    }

    private async deleteFolder(name: string, parent: string | null): Promise<void> {
        const ok = await confirmDialog('Delete this folder?', `What is in "${name}" moves up one level. No items are deleted.`, 'Delete folder', true);
        if (ok) await this.run(async () => { await this.folders.remove(this.folderId); return parent; }, 'Folder deleted');
    }

    protected render(): TemplateResult {
        const folder = this.folderId === 'new' ? undefined : this.folders.get(this.folderId);
        if (this.folderId !== 'new' && !folder) return html`<div class="page"><op-empty heading="That folder is gone."><op-button slot="action" href="#/items">Back to items</op-button></op-empty></div>`;

        // A folder cannot go into itself or into what is inside it.
        const without = new Set(folder ? this.folders.tree().filter((f) => this.folders.path(f.id).some((p) => p.id === folder.id)).map((f) => f.id) : []);
        const parent = folder ? folder.parent : this.parentId && this.folders.get(this.parentId) ? this.parentId : null;

        return html`<div class="page"><op-page-head heading=${folder ? 'Edit folder' : 'New folder'}></op-page-head>
            <form class="item-form" @submit=${(e: Event) => this.save(e)}>
                <op-input name="name" label="Name" required maxlength=${MAX_FOLDER_NAME} autofocus .value=${folder?.name ?? ''}></op-input>
                <op-select name="parent" label="Inside" .options=${folderOptions(this.folders, without)} .value=${parent ?? 'root'}></op-select>
                ${this.error ? html`<op-notice variant="error">${this.error}</op-notice>` : nothing}
                <div class="actions">${folder ? html`<op-button variant="danger" ?disabled=${this.busy} @click=${() => void this.deleteFolder(folder.name, folder.parent)}>Delete folder</op-button>` : nothing}
                    <op-button variant="quiet" href="#/items">Cancel</op-button><op-button type="submit" ?disabled=${this.busy}>${this.busy ? 'Saving...' : 'Save folder'}</op-button></div>
            </form></div>`;
    }
}

customElements.define('op-folder', OpFolder);
