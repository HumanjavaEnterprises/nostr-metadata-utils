import { DNSRecord } from '../types/index.js';
// @ts-expect-error -- dns-packet has no type declarations
import * as dnsPacket from 'dns-packet';
import * as dgram from 'dgram';
import crypto from 'crypto';

/**
 * NIP-05/NIP-01 require pubkeys to be 32-byte lowercase hex (64 chars).
 * Returns the normalized (trimmed, lowercased) pubkey if it conforms,
 * otherwise undefined. Rejects npub-form, wrong-length, and non-hex values.
 */
export function normalizePubkey(value?: string): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(normalized) ? normalized : undefined;
}

export class DNSValidator {
  private readonly DNS_SERVERS = [
    { ip: '8.8.8.8', port: 53 },    // Google DNS
    { ip: '1.1.1.1', port: 53 },    // Cloudflare DNS
    { ip: '9.9.9.9', port: 53 }     // Quad9 DNS
  ];

  async validate(identifier: string): Promise<{ isValid: boolean; pubkey?: string }> {
    try {
      const [username, domain] = identifier.split('@');
      if (!username || !domain) {
        throw new Error('Invalid identifier format. Expected format: username@domain');
      }

      // First try the well-known URL method
      try {
        const wellKnownUrl = `https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(username)}`;
        const response = await globalThis.fetch(wellKnownUrl);
        if (!response.ok) {
          throw new Error(`Well-known request failed with status ${response.status}`);
        }
        const data = await response.json() as { names?: Record<string, string> };

        if (data.names && Object.prototype.hasOwnProperty.call(data.names, username)) {
          // The domain answered authoritatively for this name. Accept the
          // mapping only if the value is a valid 32-byte hex pubkey
          // (NIP-05/NIP-01 require 64-char lowercase hex); reject npub,
          // wrong-length, or garbage values instead of reporting them as
          // verified.
          const pubkey = normalizePubkey(data.names[username]);
          return pubkey ? { isValid: true, pubkey } : { isValid: false };
        }
      } catch (error) {
        console.warn('Well-known URL check failed, falling back to DNS TXT records');
      }

      // Check DNS TXT records
      const txtRecords = await this.queryDNSTxtRecords(domain);
      const nostrRecord = txtRecords.find(record => 
        record.value.startsWith('nostr=') && 
        record.value.includes(`${username}:`)
      );

      if (!nostrRecord) {
        return { isValid: false };
      }

      const pubkey = normalizePubkey(this.extractPubkeyFromTXT(nostrRecord.value, username));
      return pubkey ? { isValid: true, pubkey } : { isValid: false };

    } catch (error) {
      console.error('DNS validation error:', error);
      return { isValid: false };
    }
  }

  private async queryDNSTxtRecords(domain: string): Promise<DNSRecord[]> {
    const socket = dgram.createSocket('udp4');
    const records: DNSRecord[] = [];
    let resolved = false;

    for (const server of this.DNS_SERVERS) {
      if (resolved) break;

      try {
        const packet = dnsPacket.encode({
          type: 'query',
          id: crypto.randomBytes(2).readUInt16BE(0) || 1, // ensure non-zero
          flags: dnsPacket.RECURSION_DESIRED,
          questions: [{
            type: 'TXT',
            name: domain
          }]
        });

        const response = await new Promise<Buffer>((resolve, reject) => {
          const timeout = setTimeout(() => {
            socket.removeAllListeners();
            reject(new Error('DNS query timeout'));
          }, 5000);

          socket.on('message', (message) => {
            clearTimeout(timeout);
            resolve(message);
          });

          socket.on('error', (error) => {
            clearTimeout(timeout);
            reject(error);
          });

          socket.send(packet, server.port, server.ip);
        });

        const decoded = dnsPacket.decode(response);
        
        if (decoded.answers && decoded.answers.length > 0) {
          resolved = true;
          decoded.answers.forEach((answer: { type: string; name: string; data: Buffer[]; ttl: number }) => {
            if (answer.type === 'TXT') {
              const txtStrings = answer.data.map((buf: Buffer) => buf.toString());
              records.push({
                type: 'TXT',
                name: answer.name,
                value: txtStrings.join(''),
                ttl: answer.ttl
              });
            }
          });
        }
      } catch (error) {
        console.warn(`DNS query failed for server ${server.ip}:`, error);
        continue;
      }
    }

    socket.close();
    return records;
  }

  private extractPubkeyFromTXT(txtRecord: string, username: string): string | undefined {
    const nostrPrefix = 'nostr=';
    if (!txtRecord.startsWith(nostrPrefix)) {
      return undefined;
    }

    const records = txtRecord.slice(nostrPrefix.length).split(' ');
    for (const record of records) {
      const [name, pubkey] = record.split(':');
      if (name === username) {
        return pubkey;
      }
    }

    return undefined;
  }
}
