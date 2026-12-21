import { html, svg, type TemplateResult } from 'lit';
import type { Drawing } from '@ownpass/web-core/vault/barcode';

/** A drawing as an SVG. A barcode stays black on white (see .scan in the stylesheet), or a till cannot read it. */
export function renderDrawing(d: Drawing, label: string): TemplateResult {
    if (d.kind === 'qr') {
        const side = d.modules.length + 8;
        let path = '';
        d.modules.forEach((row, y) => row.forEach((dark, x) => { if (dark) path += `M${x + 4} ${y + 4}h1v1h-1z`; }));

        return html`${svg`<svg class="barcode qr" viewBox="0 0 ${side} ${side}" role="img" aria-label=${label} shape-rendering="crispEdges"><path d=${path}/></svg>`}`;
    }
    let x = 10;
    let path = '';
    [...d.widths].forEach((w, i) => {
        const width = Number(w);
        if (i % 2 === 0) path += `M${x} 0h${width}v60h-${width}z`;
        x += width;
    });

    return html`${svg`<svg class="barcode" viewBox="0 0 ${x + 10} 60" preserveAspectRatio="none" role="img" aria-label=${label} shape-rendering="crispEdges"><path d=${path}/></svg>`}`;
}
