package com.rsdp.officeproduct.importer.service;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.function.ToIntFunction;

/** Bounded process-local reuse of recent render inputs. Source reads stay outside the cache lock. */
public final class RenderInputCache<K, V> {
    private record Entry<V>(V value, long expiresAt, int weight) {}

    private final LinkedHashMap<K, Entry<V>> entries = new LinkedHashMap<>(16, .75f, true);
    private final long ttlNanos;
    private final int maximumWeight;
    private final ToIntFunction<V> weigh;
    private int weight;

    public RenderInputCache(Duration ttl, int maximumWeight, ToIntFunction<V> weigh) {
        this.ttlNanos = ttl.toNanos();
        this.maximumWeight = maximumWeight;
        this.weigh = weigh;
    }

    public synchronized V get(K key) {
        var entry = entries.get(key);
        if (entry == null) return null;
        if (System.nanoTime() - entry.expiresAt() < 0) return entry.value();
        remove(key);
        return null;
    }

    public synchronized void put(K key, V value) {
        int size = weigh.applyAsInt(value);
        remove(key);
        if (size > maximumWeight) return;
        while (size > maximumWeight - weight) {
            remove(entries.firstEntry().getKey());
        }
        entries.put(key, new Entry<>(value, System.nanoTime() + ttlNanos, size));
        weight += size;
    }

    public synchronized void remove(K key) {
        var removed = entries.remove(key);
        if (removed != null) weight -= removed.weight();
    }
}
