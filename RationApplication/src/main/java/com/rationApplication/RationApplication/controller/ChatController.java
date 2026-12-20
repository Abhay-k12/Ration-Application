package com.rationApplication.RationApplication.controller;

import com.rationApplication.RationApplication.entity.ChatAttachment;
import com.rationApplication.RationApplication.entity.ChatMessage;
import com.rationApplication.RationApplication.service.ChatService;
import com.rationApplication.RationApplication.service.ChatStreamRegistry;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/chat")
@PreAuthorize("hasAnyRole('ADMIN', 'DISTRIBUTOR')")
@Slf4j
public class ChatController {

    @Autowired
    private ChatService chatService;

    @Autowired
    private ChatStreamRegistry chatStreamRegistry;

    @GetMapping("/contacts")
    public ResponseEntity<?> getContacts(Authentication authentication) {
        try {
            List<Map<String, Object>> contacts = chatService.getContacts(authentication.getName());
            return ResponseEntity.ok(Map.of("success", true, "contacts", contacts));
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error loading contacts: {}", e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to load contacts"));
        }
    }

    @GetMapping("/messages/{peerUsername}")
    public ResponseEntity<?> getMessages(@PathVariable String peerUsername, Authentication authentication) {
        try {
            List<ChatMessage> messages = chatService.getConversationMessages(authentication.getName(), peerUsername);
            return ResponseEntity.ok(Map.of("success", true, "messages", messages));
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error loading messages: {}", e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to load messages"));
        }
    }

    @PostMapping(value = "/send", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> sendMessage(
            @RequestParam("receiverUsername") String receiverUsername,
            @RequestParam(value = "text", required = false) String text,
            @RequestParam(value = "file", required = false) MultipartFile file,
            Authentication authentication) {
        try {
            ChatMessage saved = chatService.sendMessage(authentication.getName(), receiverUsername, text, file);
            Map<String, Object> body = new HashMap<>();
            body.put("success", true);
            body.put("message", saved);
            return ResponseEntity.status(HttpStatus.CREATED).body(body);
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error sending message: {}", e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to send message"));
        }
    }

    @PostMapping("/markRead/{peerUsername}")
    public ResponseEntity<?> markRead(@PathVariable String peerUsername, Authentication authentication) {
        try {
            chatService.markConversationRead(authentication.getName(), peerUsername);
            return ResponseEntity.ok(Map.of("success", true));
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to mark messages as read"));
        }
    }

    @GetMapping("/unreadCount")
    public ResponseEntity<?> getUnreadCount(Authentication authentication) {
        try {
            long unreadCount = chatService.getTotalUnreadCount(authentication.getName());
            return ResponseEntity.ok(Map.of("success", true, "unreadCount", unreadCount));
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to get unread count"));
        }
    }

    @GetMapping("/attachment/{attachmentId}")
    public ResponseEntity<?> downloadAttachment(
            @PathVariable String attachmentId,
            @RequestParam(value = "download", defaultValue = "false") boolean download,
            Authentication authentication) {
        try {
            ChatAttachment attachment = chatService.getAttachment(attachmentId, authentication.getName());
            MediaType mediaType;
            try {
                mediaType = MediaType.parseMediaType(attachment.getContentType());
            } catch (Exception e) {
                mediaType = MediaType.APPLICATION_OCTET_STREAM;
            }

            ContentDisposition disposition = (download ? ContentDisposition.attachment() : ContentDisposition.inline())
                    .filename(attachment.getFileName(), StandardCharsets.UTF_8)
                    .build();

            return ResponseEntity.ok()
                    .contentType(mediaType)
                    .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                    .body(attachment.getData());
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error retrieving attachment {}: {}", attachmentId, e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to load attachment"));
        }
    }

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamMessages(Authentication authentication) {
        return chatStreamRegistry.register(authentication.getName());
    }

    @PutMapping("/message/{messageId}")
    public ResponseEntity<?> editMessage(
            @PathVariable String messageId,
            @RequestBody Map<String, String> body,
            Authentication authentication) {
        try {
            String newText = body != null ? body.get("text") : "";
            ChatMessage updated = chatService.editMessage(messageId, authentication.getName(), newText);
            return ResponseEntity.ok(Map.of("success", true, "message", updated));
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error editing message {}: {}", messageId, e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to edit message"));
        }
    }

    @DeleteMapping("/message/{messageId}")
    public ResponseEntity<?> deleteMessage(
            @PathVariable String messageId,
            @RequestParam(value = "mode", defaultValue = "ME") String mode,
            Authentication authentication) {
        try {
            ChatMessage result = chatService.deleteMessage(messageId, authentication.getName(), mode);
            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("mode", mode.toUpperCase());
            response.put("message", result);
            return ResponseEntity.ok(response);
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error deleting message {}: {}", messageId, e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to delete message"));
        }
    }

    @DeleteMapping("/clear/{peerUsername}")
    public ResponseEntity<?> clearChat(@PathVariable String peerUsername, Authentication authentication) {
        try {
            int cleared = chatService.clearChat(authentication.getName(), peerUsername);
            return ResponseEntity.ok(Map.of("success", true, "clearedCount", cleared));
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            log.error("[CHAT] Error clearing chat with {}: {}", peerUsername, e.getMessage(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to clear chat"));
        }
    }
}
