import '@ownpass/web-core/css/app.css';
import './ui/app';
import { initCrypto } from '@ownpass/web-core/crypto/primitives';

// Fetch libsodium while the person types, so logging in does not wait for it. A failure shows when it is needed.
void initCrypto().catch(() => {});
