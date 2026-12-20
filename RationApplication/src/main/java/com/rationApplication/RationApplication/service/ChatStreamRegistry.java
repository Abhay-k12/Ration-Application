package com.rationApplication.RationApplication.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Manages active SSE connections per authenticated username so chat messages
 * and read receipts are pushed immediately without external message brokers.
 */
@Component
@Slf4j
public class ChatStreamRegistry {

    private static final long SSE_TIMEOUT_MS = 30 * 60 * 1000L; // 30 minutes
    private final Map<String, CopyOnWriteArrayList<SseEmitter>> emittersByUser = new ConcurrentHashMap<>();

    public SseEmitter register(String username) {
        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.computeIfAbsent(username, k -> new CopyOnWriteArrayList<>());
        list.add(emitter);

        Runnable cleanup = () -> removeEmitter(username, emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(ex -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("CONNECTED")
                    .data(Map.of("username", username, "timestamp", System.currentTimeMillis())));
        } catch (IOException | IllegalStateException e) {
            removeEmitter(username, emitter);
        }

        return emitter;
    }

    public void sendToUser(String username, String eventName, Object payload) {
        if (username == null || username.isBlank()) return;
        List<SseEmitter> emitters = emittersByUser.get(username);
        if (emitters == null || emitters.isEmpty()) return;

        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name(eventName).data(payload));
            } catch (IOException | IllegalStateException e) {
                log.debug("[CHAT-SSE] Removing stale emitter for user {}: {}", username, e.getMessage());
                removeEmitter(username, emitter);
            }
        }
    }

    private void removeEmitter(String username, SseEmitter emitter) {
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.get(username);
        if (list != null) {
            list.remove(emitter);
            if (list.isEmpty()) {
                emittersByUser.remove(username, list);
            }
        }
    }
}
