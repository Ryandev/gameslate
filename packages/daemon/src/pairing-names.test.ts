import { describe, expect, it } from 'vitest';
import { deviceName } from './pairing-names.js';

describe('deviceName', () => {
    it.each([
        [
            'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
            'iPad · Safari',
        ],
        [
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1',
            'iPhone · Chrome',
        ],
        [
            'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
            'Android · Chrome',
        ],
        [
            'Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0',
            'Android · Firefox',
        ],
        [
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
            'Windows · Edge',
        ],
        [
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
            'Mac · Safari',
        ],
        ['curl/8.5.0', 'Device'],
        ['<script>alert(1)</script> iPad', 'iPad'],
        [undefined, 'Device'],
    ])('PAIRING-13: %s reads %s, from the fixed list only', (ua, name) => {
        expect(deviceName(ua)).toBe(name);
    });
});
