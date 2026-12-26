import { html, nothing, type TemplateResult } from 'lit';
import { rotateVaultKey, RotationUncertainError } from '@ownpass/web-core/auth/rotate';
import type { Sharing } from '@ownpass/web-core/vault/sharing';
import { unlockVault } from '@ownpass/web-core/auth/unlock';
import { buildExport } from '@ownpass/web-core/vault/export';
import type { Folders } from '@ownpass/web-core/vault/folders';
import type { Groups } from '@ownpass/web-core/vault/groups';
import type { Vault } from '@ownpass/web-core/vault/vault';
import { passwordChange, newRecoveryKey } from '@ownpass/web-core/crypto/keys';
import { initCrypto } from '@ownpass/web-core/crypto/primitives';
import type { Account } from '@ownpass/web-core/api/types';
import { PROFILE_SECTIONS, type ProfileSection } from './accountPages';
import { authProof, errorText, formValues, MIN_PASSWORD, pageHead } from '@ownpass/web-core/ui/common';
import { api, devices, state } from '@ownpass/web-core/ui/context';
import '@ownpass/design-system';
import { LightElement } from '@ownpass/web-core/ui/light';
import { copyText } from '@ownpass/web-core/ui/clipboard';
import { downloadJson } from './download';
import './import';
import { version } from '../../package.json';
import { qrModules } from '@ownpass/web-core/vault/barcode';
import { renderDrawing } from './barcode';
import { toast } from '@ownpass/web-core/ui/toast';

/** The signed in person's own settings. */
export class OpProfile extends LightElement {
    static properties = {
        section: { attribute: false }, account: { state: true }, errors: { state: true }, busy: { state: true }, setup: { state: true }, backupCodes: { state: true }, recoveryKey: { state: true }, disabling: { state: true },
    };

    declare section: string;
    declare account: Account;
    declare errors: Partial<Record<ProfileSection, string>>;
    declare busy: ProfileSection | '';
    declare setup: { secret: string; otpauthUri: string } | null;
    declare backupCodes: string[];
    declare recoveryKey: string;
    declare disabling: boolean;
    /** Set by the vault screen, which also reloads the records after a rotation. */
    declare sharing: Sharing;
    declare vault: Vault;
    declare folders: Folders;
    declare groups: Groups;
    onRotated: () => void = () => {};
    onImported: () => void = () => {};
    onLock: () => void = () => {};

    constructor() {
        super();
        this.section = 'details';
        this.errors = {};
        this.busy = '';
        this.setup = null;
        this.backupCodes = [];
        this.recoveryKey = '';
        this.disabling = false;
        this.account = state.unlocked?.account as Account;
    }

    private async run(section: ProfileSection, work: () => Promise<void>): Promise<void> {
        this.busy = section;
        this.errors = { ...this.errors, [section]: '' };
        try {
            await work();
        } catch (e) {
            this.errors = { ...this.errors, [section]: errorText(e) };
        } finally {
            this.busy = '';
        }
    }

    private saveDetails(event: Event): Promise<void> {
        const v = formValues(event);

        const form = event.target as HTMLFormElement;

        return this.run('details', async () => {
            const oldEmail = this.account.email;
            const email = (v.email ?? '').trim();
            // The server asks for the password when the address changes.
            const moves = email.toLowerCase() !== oldEmail.toLowerCase();
            if (moves && !v.current) throw new Error('Type your current password to change the e-mail address.');
            const proof = moves ? { currentAuthKey: await authProof(v.current ?? '') } : {};
            const updated = await api.send<Account>('PATCH', '/v1/account', { body: { name: (v.name ?? '').trim(), email, websiteIcons: v.icons === 'on', ...proof } });
            form.reset();
            Object.assign(this.account, updated.body);
            // The device token is kept per e-mail address, and the address is the login name.
            const known = devices.get(oldEmail);
            if (known && oldEmail.toLowerCase() !== updated.body.email.toLowerCase()) {
                devices.set(updated.body.email, known);
                devices.clear(oldEmail);
            }
            window.dispatchEvent(new Event('ownpass-account'));
            toast('Details saved');
        });
    }

    private changePassword(event: Event): Promise<void> {
        const v = formValues(event);
        const form = event.target as HTMLFormElement;

        return this.run('password', async () => {
            if ((v.password ?? '').length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters. A few random words make a good one.`);
            if (v.password !== v.repeat) throw new Error('The two new passwords differ. Type them again.');
            await initCrypto();
            const currentAuthKey = await authProof(v.current ?? '');
            const change = await passwordChange(this.account.id, state.unlocked!.vaultKey, v.password ?? '');
            await api.send('PUT', '/v1/account/password', { body: { currentAuthKey, ...change } });
            form.reset();
            toast('Password changed. Your other devices are logged out.');
        });
    }

    private makeRecoveryKey(event: Event): Promise<void> {
        const v = formValues(event);
        const form = event.target as HTMLFormElement;

        return this.run('recovery', async () => {
            await initCrypto();
            const currentAuthKey = await authProof(v.current ?? '');
            const made = await newRecoveryKey(this.account.id, state.unlocked!.vaultKey);
            await api.send('PUT', '/v1/account/recovery-key', { body: { currentAuthKey, recoveryAuthKey: made.recoveryAuthKey, recoveryProtectedVaultKey: made.recoveryProtectedVaultKey } });
            this.recoveryKey = made.recoveryKeyText;
            form.reset();
        });
    }

    private rotateKey(event: Event): Promise<void> {
        const v = formValues(event);
        const form = event.target as HTMLFormElement;

        return this.run('key', async () => {
            try {
                await rotateVaultKey(api, state.unlocked!, this.sharing, { password: v.current ?? '', recoveryKey: v.recoveryKey ?? '', full: v.full === 'on' });
            } catch (e) {
                // Writing with a key the server may have dropped would damage records, so the vault closes.
                if (e instanceof RotationUncertainError) {
                    toast(e.message);
                    this.onLock();
                }
                throw e;
            }
            form.reset();
            this.onRotated();
            toast('Vault key changed. Your other devices are logged out.');
        });
    }

    private exportData(event: Event): Promise<void> {
        const v = formValues(event);
        const form = event.target as HTMLFormElement;

        return this.run('export', async () => {
            const session = state.unlocked;
            // The file shows every secret, so an unlocked screen alone is not enough to make it.
            const proven = await unlockVault(api, this.account, v.exportPassword ?? '');
            proven.vaultKey.fill(0);
            proven.secretKey.fill(0);
            await this.vault.sync();
            await this.folders.load();
            // A vault that locked meanwhile is empty, and nobody is there to receive the file.
            if (state.unlocked !== session) return;
            const { file, complete } = buildExport(this.vault, this.folders);
            downloadJson(`ownpass-export-${file.exportedAt.slice(0, 10)}.json`, file);
            form.reset();
            if (!complete) this.errors = { ...this.errors, export: 'The file was made, but it is not complete: some items could not be read or are held back because a key changed.' };
            else toast(`${file.items.length} ${file.items.length === 1 ? 'item' : 'items'} exported`);
        });
    }

    private beginTotp(event: Event): Promise<void> {
        const v = formValues(event);

        return this.run('totp', async () => { this.setup = await api.post('/v1/account/mfa/totp', { currentAuthKey: await authProof(v.current ?? '') }); });
    }

    private confirmTotp(event: Event): Promise<void> {
        const v = formValues(event);

        return this.run('totp', async () => {
            const done = await api.send<{ backupCodes: string[] }>('PUT', '/v1/account/mfa/totp', { body: { code: (v.code ?? '').trim() } });
            this.backupCodes = done.body.backupCodes;
            this.account.mfaEnabled = true;
            this.setup = null;
            this.requestUpdate();
        });
    }

    private disableTotp(event: Event): Promise<void> {
        const v = formValues(event);

        return this.run('totp', async () => {
            await api.send('DELETE', '/v1/account/mfa/totp', { body: { currentAuthKey: await authProof(v.current ?? '') } });
            this.account.mfaEnabled = false;
            this.disabling = false;
            toast('Two-factor authentication is off');
            this.requestUpdate();
        });
    }

    private passwordField(name: string, label: string, autocomplete = 'current-password'): TemplateResult {
        return html`<op-input name=${name} type="password" label=${label} autocomplete=${autocomplete} required></op-input>`;
    }

    private failure(section: ProfileSection): TemplateResult | typeof nothing {
        const text = this.errors[section];

        return text ? html`<op-notice variant="error">${text}</op-notice>` : nothing;
    }

    protected render(): TemplateResult {
        const section = Object.hasOwn(PROFILE_SECTIONS, this.section) ? this.section as ProfileSection : 'details';

        return html`<div class="page">${pageHead(PROFILE_SECTIONS[section])}<div class=${section === 'import' ? 'solo wide' : 'solo'}>${this.renderSection(section)}</div></div>`;
    }

    private renderSection(section: ProfileSection): TemplateResult {
        const a = this.account;

        switch (section) {
            case 'details': return html`<form class="item-form" @submit=${(e: Event) => void this.saveDetails(e)}>
                <op-input name="name" label="Name" .value=${a.name} required maxlength="100"></op-input>
                <op-input name="email" type="email" label="E-mail address" hint="This is also the name you log in with." .value=${a.email} required></op-input>
                <op-input name="current" type="password" label="Current password" hint="Only needed to change the e-mail address." autocomplete="current-password" optional></op-input>
                <op-checkbox name="icons" ?checked=${(a as { websiteIcons?: boolean }).websiteIcons !== false}>Show website icons. Your server then learns which websites you have logins for.</op-checkbox>
                ${this.failure('details')}<div class="actions"><op-button type="submit" ?disabled=${this.busy === 'details'}>Save details</op-button></div>
                <p class="muted">OwnPass web app ${version}</p></form>`;

            case 'password': return html`<form class="item-form" @submit=${(e: Event) => void this.changePassword(e)}>
                <p class="muted">Your master password is the one password you have to remember. It logs you in and unlocks your vault. The password itself is never sent to the server, so nobody there can look it up or reset it for you.</p>
                <p class="muted">Changing it keeps your items and your recovery key as they are. Your other devices are logged out, so log in on them again with the new password.</p>
                ${this.passwordField('current', 'Current password')}${this.passwordField('password', 'New password', 'new-password')}${this.passwordField('repeat', 'Repeat new password', 'new-password')}
                ${this.failure('password')}<div class="actions"><op-button type="submit" ?disabled=${this.busy === 'password'}>${this.busy === 'password' ? 'Working...' : 'Change password'}</op-button></div></form>`;

            case 'recovery': return html`<div class="item-form"><p class="muted">The recovery key is a spare key to your vault, made by OwnPass. If you forget your master password, it lets you choose a new one, and it is the only way back into your account. Lose both and your items cannot be recovered, not even by an administrator.</p>
                <p class="muted">It is shown only when it is made. Make a new one if you lost it or someone else may have seen it: the old one then stops working. You also need it to change your vault key.</p>
                ${this.recoveryKey ? html`<op-password large .value=${this.recoveryKey}></op-password>
                    <op-notice variant="info">This is shown once. Print it or keep it somewhere safe, away from this device.</op-notice>
                    <div class="actions"><op-button variant="quiet" @click=${() => void copyText(this.recoveryKey, 'Recovery key')}>Copy</op-button>
                        <op-button @click=${() => { this.recoveryKey = ''; }}>I have stored it</op-button></div>`
                    : html`<form class="item-form" @submit=${(e: Event) => void this.makeRecoveryKey(e)}>${this.passwordField('current', 'Current password')}
                        ${this.failure('recovery')}<div class="actions"><op-button type="submit" variant="quiet" ?disabled=${this.busy === 'recovery'}>Make a new recovery key</op-button></div></form>`}</div>`;

            case 'key': return html`<form class="item-form" @submit=${(e: Event) => void this.rotateKey(e)}>
                <p class="muted">The vault key is what actually encrypts your vault. OwnPass made it when your account was created and uses it for you: you never see or type it. Your master password only unlocks it, so changing your password keeps the same vault key.</p>
                <p class="muted">You normally never need to change it. Do so if you lost a device, or think someone got hold of the key. Your items stay as they are, and your other devices are logged out, so log in on them again.</p>
                <p class="muted">A new key cannot take back what someone has already copied. If that may have happened, also change the passwords of the websites concerned.</p>
                ${this.passwordField('current', 'Current password')}
                <op-input name="recoveryKey" label="Recovery key" hint="The new vault key is stored under it too, so it keeps working." autocomplete="off" mono required></op-input>
                <op-checkbox name="full">Also give every item of yours a new key and encrypt it again. Choose this if someone may have copied your data. It takes longer.</op-checkbox>
                ${this.failure('key')}<div class="actions"><op-button type="submit" variant="quiet" ?disabled=${this.busy !== ''}>${this.busy === 'key' ? 'Working...' : 'Change vault key'}</op-button></div></form>`;

            case 'totp': return this.renderTotp();

            case 'import': return html`<op-import .vault=${this.vault} .folders=${this.folders} .onImported=${() => this.onImported()}></op-import>`;

            case 'export': return html`<form class="item-form" @submit=${(e: Event) => void this.exportData(e)}>
                <p class="muted">Download your items, including those shared with you, as a JSON file.</p>
                <op-notice variant="warning"><strong>The file is not encrypted.</strong> Anyone who opens it can read every password in it. Keep it somewhere safe and delete it when you no longer need it.</op-notice>
                ${this.passwordField('exportPassword', 'Current password')}
                ${this.failure('export')}<div class="actions"><op-button type="submit" variant="quiet" ?disabled=${this.busy !== ''}>${this.busy === 'export' ? 'Working...' : 'Export to a file'}</op-button></div></form>`;
        }
    }

    private renderTotp(): TemplateResult {
        const error = this.failure('totp');
        if (this.backupCodes.length) {
            return html`<div class="item-form"><p>Two-factor authentication is on. These backup codes each work once if you lose your authenticator. They are shown only now.</p>
                <op-password large .value=${this.backupCodes.join('\n')}></op-password>
                <div class="actions"><op-button variant="quiet" @click=${() => void copyText(this.backupCodes.join('\n'), 'Backup codes')}>Copy</op-button>
                    <op-button @click=${() => { this.backupCodes = []; }}>I have stored them</op-button></div></div>`;
        }
        if (this.setup) {
            return html`<div class="item-form"><p>Scan this code with an authenticator app, then enter the code it shows.</p>
                <div class="scan" style="max-width: 260px; margin: 0;">${renderDrawing({ kind: 'qr', modules: qrModules(this.setup.otpauthUri) }, 'QR code to set up two-factor authentication')}</div>
                <p class="muted">Cannot scan it? Type this key into the app instead.</p>
                <op-copyable mono .value=${this.setup.secret}>${(this.setup.secret.match(/.{1,4}/g) ?? []).join(' ')}</op-copyable>
                <form class="item-form" @submit=${(e: Event) => void this.confirmTotp(e)}>
                    <op-input name="code" label="Code from the app" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></op-input>${error}
                    <div class="actions"><op-button type="submit">Turn on</op-button><op-button variant="quiet" @click=${() => { this.setup = null; }}>Cancel</op-button></div></form></div>`;
        }
        if (this.account.mfaEnabled) {
            return this.disabling
                ? html`<form class="item-form" @submit=${(e: Event) => void this.disableTotp(e)}>${this.passwordField('current', 'Current password')}${error}
                    <div class="actions"><op-button type="submit" variant="danger">Turn off</op-button><op-button variant="quiet" @click=${() => { this.disabling = false; }}>Cancel</op-button></div></form>`
                : html`<div class="item-form"><p>On. Logging in asks for a code from your authenticator app.</p>${error}<div class="actions"><op-button variant="quiet" @click=${() => { this.disabling = true; }}>Turn off</op-button></div></div>`;
        }

        return html`<div class="item-form"><p>Off. Only your master password and device are checked.</p>
            <form class="item-form" @submit=${(e: Event) => void this.beginTotp(e)}>${this.passwordField('current', 'Current password')}
                ${error}<div class="actions"><op-button type="submit" variant="quiet" ?disabled=${this.busy === 'totp'}>Turn on</op-button></div></form></div>`;
    }
}

customElements.define('op-profile', OpProfile);
