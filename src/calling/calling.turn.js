import { env } from '../config/env.js';

const STUN_ONLY = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.relay.metered.ca:80'] }];

export async function getIceServers() {
    const { METERED_TURN_USERNAME: username, METERED_TURN_CREDENTIAL: credential } = env;
    if (!username || !credential) return STUN_ONLY;

    return [
        ...STUN_ONLY,
        {
            urls: [
                'turn:sg.relay.metered.ca:80',
                'turn:sg.relay.metered.ca:80?transport=tcp',
                'turn:sg.relay.metered.ca:443',
                'turns:sg.relay.metered.ca:443?transport=tcp',
            ],
            username,
            credential,
        },
    ];
}