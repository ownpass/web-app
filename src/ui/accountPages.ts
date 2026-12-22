/** The pages of the account area. They replace the item types in the sidebar. */
export const PROFILE_SECTIONS = {
    details: 'Your details',
    password: 'Master password',
    recovery: 'Recovery key',
    totp: 'Two-factor authentication',
    key: 'Vault key',
    import: 'Import data',
    export: 'Export your data',
} as const;

export type ProfileSection = keyof typeof PROFILE_SECTIONS;

export interface AccountPage {
    /** The hash without "#/". */
    path: string;
    label: string;
}

const profile = (section: ProfileSection, label: string = PROFILE_SECTIONS[section]): AccountPage => ({
    path: section === 'details' ? 'profile' : `profile/${section}`, label,
});

export function accountMenu(admin: boolean): { title: string; pages: AccountPage[] }[] {
    const own = [
        profile('details'), profile('password'), profile('recovery'), profile('totp', 'Two-factor'), profile('key'),
        { path: 'groups', label: 'Groups' }, { path: 'emergency', label: 'Emergency access' }, { path: 'devices', label: 'Devices' }, profile('import'), profile('export', 'Export data'),
    ];
    const administration = [{ path: 'types', label: 'Item types' }, { path: 'applications', label: 'Applications' }, { path: 'accounts', label: 'Accounts' }];

    return [{ title: 'Your account', pages: own }, ...(admin ? [{ title: 'Administration', pages: administration }] : [])];
}

/** Which entry of the menu a route belongs to, or null when it is outside the account area. */
export function accountPath(page: string, id?: string): string | null {
    if (page === 'profile') return id && id !== 'details' && Object.hasOwn(PROFILE_SECTIONS, id) ? `profile/${id}` : 'profile';
    if (page === 'invite') return 'accounts';

    return ['groups', 'emergency', 'devices', 'types', 'applications', 'accounts'].includes(page) ? page : null;
}
