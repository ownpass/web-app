/** Hands a value to the browser as a JSON file to save. Nothing is sent anywhere. */
export function downloadJson(filename: string, value: unknown): void {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    // Not at once: some browsers read the address only after the click has returned.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
