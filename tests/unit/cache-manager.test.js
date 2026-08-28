import { describe, it, expect, vi } from 'vitest';
import { resolveNodeListWithCache } from '../../functions/modules/subscription/cache-manager.js';

function createStorage(cachedData) {
    return {
        get: vi.fn().mockResolvedValue(cachedData)
    };
}

describe('resolveNodeListWithCache', () => {
    it('returns a fresh non-empty cache without refreshing', async () => {
        const refreshNodes = vi.fn().mockResolvedValue('trojan://password@1.2.3.5:443#JP-01');
        const context = {};

        const result = await resolveNodeListWithCache({
            storageAdapter: createStorage({
                nodes: 'trojan://password@1.2.3.4:443#HK-01',
                timestamp: Date.now(),
                nodeCount: 1,
                sources: ['airport']
            }),
            cacheKey: 'node_cache_token_test',
            forceRefresh: false,
            refreshNodes,
            context,
            targetMisubsCount: 1
        });

        expect(result.combinedNodeList).toBe('trojan://password@1.2.3.4:443#HK-01');
        expect(result.cacheHeaders['X-Cache-Status']).toBe('HIT');
        expect(result.cacheHeaders['X-Node-Count']).toBe('1');
        expect(refreshNodes).not.toHaveBeenCalled();
        expect(context.generationStats.totalNodes).toBe(1);
    });

    it('refreshes synchronously when a fresh cache contains zero nodes', async () => {
        const refreshNodes = vi.fn().mockResolvedValue('trojan://password@1.2.3.4:443#HK-01');

        const result = await resolveNodeListWithCache({
            storageAdapter: createStorage({
                nodes: '',
                timestamp: Date.now(),
                nodeCount: 0,
                sources: ['airport']
            }),
            cacheKey: 'node_cache_token_test',
            forceRefresh: false,
            refreshNodes,
            context: {},
            targetMisubsCount: 1
        });

        expect(result.combinedNodeList).toBe('trojan://password@1.2.3.4:443#HK-01');
        expect(result.cacheHeaders['X-Cache-Status']).toBe('MISS');
        expect(result.cacheHeaders['X-Node-Count']).toBe('1');
        expect(refreshNodes).toHaveBeenCalledTimes(1);
        expect(refreshNodes).toHaveBeenCalledWith(false);
    });

    it('returns a fresh aggregate cache even when the final output is much smaller than source history', async () => {
        const refreshNodes = vi.fn().mockResolvedValue('trojan://fresh@example.com:443#Fresh');

        const result = await resolveNodeListWithCache({
            storageAdapter: createStorage({
                nodes: 'trojan://cached@example.com:443#Cached\n',
                timestamp: Date.now(),
                nodeCount: 2,
                sources: ['airport']
            }),
            cacheKey: 'node_cache_token_test',
            forceRefresh: false,
            refreshNodes,
            context: {},
            targetMisubsCount: 1
        });

        expect(result.combinedNodeList).toBe('trojan://cached@example.com:443#Cached\n');
        expect(result.cacheHeaders['X-Cache-Status']).toBe('HIT');
        expect(refreshNodes).not.toHaveBeenCalled();
    });

    it('returns a low-count stale cache immediately and refreshes it in the background', async () => {
        const refreshNodes = vi.fn().mockResolvedValue('trojan://fresh@example.com:443#Fresh');
        const waitUntil = vi.fn();

        const result = await resolveNodeListWithCache({
            storageAdapter: createStorage({
                nodes: 'trojan://cached@example.com:443#Cached\n',
                timestamp: Date.now() - (3 * 60 * 1000 + 1),
                nodeCount: 2,
                sources: ['airport']
            }),
            cacheKey: 'node_cache_token_stale_low_count',
            forceRefresh: false,
            refreshNodes,
            context: { waitUntil },
            targetMisubsCount: 1
        });

        expect(result.combinedNodeList).toBe('trojan://cached@example.com:443#Cached\n');
        expect(result.cacheHeaders['X-Cache-Status']).toBe('REFRESHING');
        expect(refreshNodes).toHaveBeenCalledWith(true);
        expect(waitUntil).toHaveBeenCalledTimes(1);
    });

    it('ignores the known partial-result signature even when no expected node count is available', async () => {
        const refreshNodes = vi.fn().mockResolvedValue('trojan://fresh@example.com:443#Fresh');
        const partialNodes = [
            'trojan://00000000-0000-0000-0000-000000000000@127.0.0.1:443#%E6%B5%81%E9%87%8F%E5%89%A9%E4%BD%99',
            'vless://11111111-1111-1111-1111-111111111111@example.com:443#11111111-1111-1111-1111-111111111111'
        ].join('\n') + '\n';

        const result = await resolveNodeListWithCache({
            storageAdapter: createStorage({
                nodes: partialNodes,
                timestamp: Date.now(),
                nodeCount: 2,
                sources: ['airport']
            }),
            cacheKey: 'node_cache_token_test',
            forceRefresh: false,
            refreshNodes,
            context: {},
            targetMisubsCount: 1
        });

        expect(result.combinedNodeList).toBe('trojan://fresh@example.com:443#Fresh');
        expect(result.cacheHeaders['X-Cache-Status']).toBe('MISS');
        expect(refreshNodes).toHaveBeenCalledWith(false);
    });
});
