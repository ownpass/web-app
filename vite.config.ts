import { defineConfig } from 'vite';

export default defineConfig({
    // One copy of Lit, also when the design system is mounted with its own node_modules.
    resolve: { dedupe: ['lit'] },
    // Not pre-bundled, so a rebuilt design system shows at once when it is mounted for development.
    // Lit's entry points that the design system uses are listed, or Vite finds them late and bundles a second copy of Lit.
    optimizeDeps: { exclude: ['@ownpass/design-system'], include: ['lit', 'lit/decorators.js', 'lit/directives/if-defined.js', 'lit/directives/unsafe-svg.js'] },
    server: { port: 5173, proxy: { '/v1': process.env.API_URL ?? 'http://localhost:8080' } },
    test: { environment: 'node', testTimeout: 30000 },
});
