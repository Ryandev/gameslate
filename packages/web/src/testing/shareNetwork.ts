import type { NetworkAccessResponse } from '@mabelguide/sdk';

/* The network switch as the PC gives it, off and on, for the tests of Share, Help and the switch. */

export const NETWORK_OFF: NetworkAccessResponse = {
    lan: false,
    fixed: false,
    link: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};

export const NETWORK_ON: Extract<NetworkAccessResponse, { lan: true }> = {
    lan: true,
    fixed: false,
    link: 'http://chimeraos.local:4310/',
    addressLink: 'http://192.168.1.250:4310/',
    secureLink: 'https://chimeraos.local:4310/',
    authority: null,
    checkProblem: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};

export const AUTHORITY = {
    fingerprint: '0A1B 2C3D 4E5F 6071 8293 A4B5 C6D7 E8F9 0A1B 2C3D 4E5F 6071 8293 A4B5 C6D7 E8F9',
    validUntil: '2046-12-13',
    endsEarly: false,
};
