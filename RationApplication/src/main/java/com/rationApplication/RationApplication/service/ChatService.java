package com.rationApplication.RationApplication.service;

import com.rationApplication.RationApplication.entity.ChatAttachment;
import com.rationApplication.RationApplication.entity.ChatMessage;
import com.rationApplication.RationApplication.entity.User;
import com.rationApplication.RationApplication.repository.ChatAttachmentRepository;
import com.rationApplication.RationApplication.repository.ChatMessageRepository;
import com.rationApplication.RationApplication.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.*;

@Service
@Slf4j
public class ChatService {

    private static final long MAX_ATTACHMENT_BYTES = 10L * 1024L * 1024L; // 10 MB

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ChatMessageRepository chatMessageRepository;

    @Autowired
    private ChatAttachmentRepository chatAttachmentRepository;

    @Autowired
    private ChatStreamRegistry chatStreamRegistry;

    public String buildConversationId(String userA, String userB) {
        if (userA == null || userB == null) {
            throw new IllegalArgumentException("Both users are required");
        }
        return userA.compareTo(userB) <= 0 ? userA + "__" + userB : userB + "__" + userA;
    }

    public String resolvePrimaryChatRole(User user) {
        if (user == null) return null;
        if (hasRole(user, "ADMIN")) return "ADMIN";
        if (hasRole(user, "DISTRIBUTOR")) return "DISTRIBUTOR";
        return null;
    }

    private boolean hasRole(User user, String expectedRole) {
        if (user.getRoles() != null) {
            for (String r : user.getRoles()) {
                if (r == null) continue;
                String normalized = r.replaceFirst("(?i)^ROLE_", "").trim().toUpperCase();
                if (expectedRole.equals(normalized)) {
                    return true;
                }
            }
        }
        return expectedRole.equalsIgnoreCase(user.getUserType());
    }

    private boolean isAccountActive(User user) {
        return user != null && !Boolean.FALSE.equals(user.getIsActive());
    }

    private boolean sameRegion(User a, User b) {
        if (a == null || b == null) return false;
        String regionA = a.getStateDistrictCode();
        String regionB = b.getStateDistrictCode();
        return regionA != null && !regionA.isBlank()
                && regionB != null && regionA.trim().equalsIgnoreCase(regionB.trim());
    }

    /**
     * Authorization policy:
     * - ADMIN can chat with any other ADMIN, and with DISTRIBUTORs in the same stateDistrictCode.
     * - DISTRIBUTOR can chat with DISTRIBUTORs and ADMINs in the same stateDistrictCode.
     * - BENEFICIARY accounts cannot participate in official chat.
     */
    public boolean canChat(User current, User target) {
        if (!isAccountActive(current) || !isAccountActive(target)) return false;
        if (current.getUsername() == null || target.getUsername() == null) return false;
        if (current.getUsername().equals(target.getUsername())) return false;

        String currentRole = resolvePrimaryChatRole(current);
        String targetRole = resolvePrimaryChatRole(target);
        if (currentRole == null || targetRole == null) return false;

        if ("ADMIN".equals(currentRole)) {
            if ("ADMIN".equals(targetRole)) return true;
            return "DISTRIBUTOR".equals(targetRole) && sameRegion(current, target);
        }

        if ("DISTRIBUTOR".equals(currentRole)) {
            return sameRegion(current, target)
                    && ("DISTRIBUTOR".equals(targetRole) || "ADMIN".equals(targetRole));
        }

        return false;
    }

    public List<Map<String, Object>> getContacts(String currentUsername) {
        User currentUser = requireChatUser(currentUsername);
        List<User> allUsers = userRepository.findAll();
        if (allUsers == null) allUsers = Collections.emptyList();

        List<ChatMessage> recentMessages = chatMessageRepository
                .findBySenderUsernameOrReceiverUsernameOrderByCreatedAtDesc(currentUsername, currentUsername);
        if (recentMessages == null) recentMessages = Collections.emptyList();

        Map<String, ChatMessage> lastMessageByPeer = new HashMap<>();
        Map<String, Integer> unreadCountByPeer = new HashMap<>();

        for (ChatMessage msg : recentMessages) {
            if (msg == null || isDeletedForUser(msg, currentUsername)) continue;
            String peer = currentUsername.equals(msg.getSenderUsername())
                    ? msg.getReceiverUsername()
                    : msg.getSenderUsername();
            if (peer == null) continue;

            lastMessageByPeer.putIfAbsent(peer, msg);
            if (currentUsername.equals(msg.getReceiverUsername()) && !msg.isRead() && !msg.isDeletedForEveryone()) {
                unreadCountByPeer.put(peer, unreadCountByPeer.getOrDefault(peer, 0) + 1);
            }
        }

        List<Map<String, Object>> contacts = new ArrayList<>();
        for (User candidate : allUsers) {
            if (!canChat(currentUser, candidate)) continue;

            String peerUsername = candidate.getUsername();
            String displayName = (candidate.getFullName() != null && !candidate.getFullName().isBlank())
                    ? candidate.getFullName().trim()
                    : peerUsername;
            ChatMessage lastMsg = lastMessageByPeer.get(peerUsername);

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("username", peerUsername);
            item.put("fullName", displayName);
            item.put("role", resolvePrimaryChatRole(candidate));
            item.put("stateDistrictCode", candidate.getStateDistrictCode() != null ? candidate.getStateDistrictCode() : "");
            item.put("email", candidate.getEmail() != null ? candidate.getEmail() : "");
            item.put("unreadCount", unreadCountByPeer.getOrDefault(peerUsername, 0));

            if (lastMsg != null) {
                item.put("lastMessageText", summarizeLastMessage(lastMsg));
                item.put("lastMessageType", lastMsg.getMessageType());
                item.put("lastMessageTime", lastMsg.getCreatedAt());
                item.put("lastMessageSender", lastMsg.getSenderUsername());
                item.put("lastMessageRead", lastMsg.isRead());
            } else {
                item.put("lastMessageText", "");
                item.put("lastMessageType", "");
                item.put("lastMessageTime", 0L);
                item.put("lastMessageSender", "");
                item.put("lastMessageRead", false);
            }
            contacts.add(item);
        }

        contacts.sort((a, b) -> {
            long timeA = ((Number) a.get("lastMessageTime")).longValue();
            long timeB = ((Number) b.get("lastMessageTime")).longValue();
            int cmp = Long.compare(timeB, timeA);
            if (cmp != 0) return cmp;
            return String.valueOf(a.get("fullName")).compareToIgnoreCase(String.valueOf(b.get("fullName")));
        });

        return contacts;
    }

    public List<ChatMessage> getConversationMessages(String currentUsername, String peerUsername) {
        User currentUser = requireChatUser(currentUsername);
        User peerUser = requireAllowedPeer(currentUser, peerUsername);

        String conversationId = buildConversationId(currentUser.getUsername(), peerUser.getUsername());
        markConversationReadInternal(conversationId, currentUser.getUsername(), peerUser.getUsername());

        List<ChatMessage> messages = chatMessageRepository.findByConversationIdOrderByCreatedAtAsc(conversationId);
        if (messages == null || messages.isEmpty()) return Collections.emptyList();

        List<ChatMessage> visible = new ArrayList<>();
        for (ChatMessage msg : messages) {
            if (msg != null && !isDeletedForUser(msg, currentUser.getUsername())) {
                visible.add(msg);
            }
        }
        return visible;
    }

    public void markConversationRead(String currentUsername, String peerUsername) {
        User currentUser = requireChatUser(currentUsername);
        User peerUser = requireAllowedPeer(currentUser, peerUsername);
        String conversationId = buildConversationId(currentUser.getUsername(), peerUser.getUsername());
        markConversationReadInternal(conversationId, currentUser.getUsername(), peerUser.getUsername());
    }

    public long getTotalUnreadCount(String currentUsername) {
        requireChatUser(currentUsername);
        return chatMessageRepository.countByReceiverUsernameAndIsReadFalse(currentUsername);
    }

    public ChatMessage sendMessage(String senderUsername, String receiverUsername, String text, MultipartFile file) throws IOException {
        User sender = requireChatUser(senderUsername);
        User receiver = requireAllowedPeer(sender, receiverUsername);

        String cleanText = text != null ? text.trim() : "";
        boolean hasFile = file != null && !file.isEmpty();

        if (cleanText.isEmpty() && !hasFile) {
            throw new IllegalArgumentException("Message text or attachment is required");
        }

        String conversationId = buildConversationId(sender.getUsername(), receiver.getUsername());
        long now = System.currentTimeMillis();

        ChatMessage message = new ChatMessage();
        message.setConversationId(conversationId);
        message.setSenderUsername(sender.getUsername());
        message.setReceiverUsername(receiver.getUsername());
        message.setText(cleanText);
        message.setCreatedAt(now);
        message.setRead(false);

        if (hasFile) {
            if (file.getSize() > MAX_ATTACHMENT_BYTES) {
                throw new IllegalArgumentException("File exceeds maximum allowed size of 10 MB");
            }
            String originalName = file.getOriginalFilename();
            String safeName = (originalName != null && !originalName.isBlank())
                    ? StringUtils.cleanPath(originalName)
                    : "attachment";
            String contentType = (file.getContentType() != null && !file.getContentType().isBlank())
                    ? file.getContentType()
                    : "application/octet-stream";

            ChatAttachment attachment = new ChatAttachment();
            attachment.setConversationId(conversationId);
            attachment.setUploadedBy(sender.getUsername());
            attachment.setReceiverUsername(receiver.getUsername());
            attachment.setFileName(safeName);
            attachment.setContentType(contentType);
            attachment.setSize(file.getSize());
            attachment.setData(file.getBytes());
            attachment.setCreatedAt(now);

            ChatAttachment savedAttachment = chatAttachmentRepository.save(attachment);

            boolean isImage = contentType.toLowerCase().startsWith("image/") || hasImageExtension(safeName);
            message.setMessageType(isImage ? "IMAGE" : "DOCUMENT");
            message.setAttachmentId(savedAttachment.getId());
            message.setAttachmentName(safeName);
            message.setAttachmentMimeType(contentType);
            message.setAttachmentSize(file.getSize());
        } else {
            message.setMessageType("TEXT");
        }

        ChatMessage savedMessage = chatMessageRepository.save(message);

        // Push real-time update to both receiver and sender (for multi-tab sync)
        chatStreamRegistry.sendToUser(receiver.getUsername(), "NEW_MESSAGE", savedMessage);
        chatStreamRegistry.sendToUser(sender.getUsername(), "NEW_MESSAGE", savedMessage);

        return savedMessage;
    }

    public ChatAttachment getAttachment(String attachmentId, String requesterUsername) {
        requireChatUser(requesterUsername);
        ChatAttachment attachment = chatAttachmentRepository.findById(attachmentId)
                .orElseThrow(() -> new IllegalArgumentException("Attachment not found"));

        boolean isParticipant = requesterUsername.equals(attachment.getUploadedBy())
                || requesterUsername.equals(attachment.getReceiverUsername());
        if (!isParticipant) {
            throw new SecurityException("Not authorized to access this attachment");
        }
        return attachment;
    }

    public ChatMessage editMessage(String messageId, String currentUsername, String newText) {
        requireChatUser(currentUsername);
        ChatMessage msg = chatMessageRepository.findById(messageId)
                .orElseThrow(() -> new IllegalArgumentException("Message not found"));

        if (!currentUsername.equals(msg.getSenderUsername())) {
            throw new SecurityException("Only the sender can edit this message");
        }
        if (msg.isDeletedForEveryone() || isDeletedForUser(msg, currentUsername)) {
            throw new IllegalArgumentException("Cannot edit a deleted message");
        }

        String cleanText = newText != null ? newText.trim() : "";
        if ("TEXT".equals(msg.getMessageType()) && cleanText.isEmpty()) {
            throw new IllegalArgumentException("Message text cannot be empty");
        }

        msg.setText(cleanText);
        msg.setEdited(true);
        msg.setEditedAt(System.currentTimeMillis());

        ChatMessage saved = chatMessageRepository.save(msg);
        chatStreamRegistry.sendToUser(msg.getReceiverUsername(), "MESSAGE_UPDATED", saved);
        chatStreamRegistry.sendToUser(msg.getSenderUsername(), "MESSAGE_UPDATED", saved);
        return saved;
    }

    public ChatMessage deleteMessage(String messageId, String currentUsername, String mode) {
        requireChatUser(currentUsername);
        ChatMessage msg = chatMessageRepository.findById(messageId)
                .orElseThrow(() -> new IllegalArgumentException("Message not found"));

        boolean isParticipant = currentUsername.equals(msg.getSenderUsername())
                || currentUsername.equals(msg.getReceiverUsername());
        if (!isParticipant) {
            throw new SecurityException("Not authorized to delete this message");
        }

        if ("EVERYONE".equalsIgnoreCase(mode)) {
            if (!currentUsername.equals(msg.getSenderUsername())) {
                throw new SecurityException("Only the sender can delete for everyone");
            }
            purgeAttachmentIfPresent(msg);
            msg.setDeletedForEveryone(true);
            msg.setText("");
            msg.setMessageType("TEXT");
            msg.setAttachmentId(null);
            msg.setAttachmentName(null);
            msg.setAttachmentMimeType(null);
            msg.setAttachmentSize(null);
            msg.setRead(true);

            ChatMessage saved = chatMessageRepository.save(msg);
            chatStreamRegistry.sendToUser(msg.getReceiverUsername(), "MESSAGE_UPDATED", saved);
            chatStreamRegistry.sendToUser(msg.getSenderUsername(), "MESSAGE_UPDATED", saved);
            return saved;
        }

        if (msg.getDeletedForUsers() == null) {
            msg.setDeletedForUsers(new ArrayList<>());
        }
        if (!msg.getDeletedForUsers().contains(currentUsername)) {
            msg.getDeletedForUsers().add(currentUsername);
        }
        if (currentUsername.equals(msg.getReceiverUsername())) {
            msg.setRead(true);
        }

        boolean deletedByBoth = msg.getDeletedForUsers().contains(msg.getSenderUsername())
                && msg.getDeletedForUsers().contains(msg.getReceiverUsername());

        if (deletedByBoth) {
            purgeAttachmentIfPresent(msg);
            chatMessageRepository.delete(msg);
        } else {
            chatMessageRepository.save(msg);
        }

        chatStreamRegistry.sendToUser(currentUsername, "MESSAGE_DELETED_FOR_ME", Map.of(
                "messageId", messageId,
                "conversationId", msg.getConversationId()
        ));
        return msg;
    }

    public int clearChat(String currentUsername, String peerUsername) {
        User currentUser = requireChatUser(currentUsername);
        User peerUser = requireAllowedPeer(currentUser, peerUsername);

        String conversationId = buildConversationId(currentUser.getUsername(), peerUser.getUsername());
        List<ChatMessage> messages = chatMessageRepository.findByConversationIdOrderByCreatedAtAsc(conversationId);
        if (messages == null || messages.isEmpty()) {
            return 0;
        }

        List<ChatMessage> toSave = new ArrayList<>();
        List<ChatMessage> toDelete = new ArrayList<>();
        int clearedCount = 0;

        for (ChatMessage msg : messages) {
            if (msg == null || isDeletedForUser(msg, currentUsername)) continue;
            if (msg.getDeletedForUsers() == null) {
                msg.setDeletedForUsers(new ArrayList<>());
            }
            msg.getDeletedForUsers().add(currentUsername);
            if (currentUsername.equals(msg.getReceiverUsername())) {
                msg.setRead(true);
            }
            clearedCount++;

            boolean deletedByBoth = msg.getDeletedForUsers().contains(msg.getSenderUsername())
                    && msg.getDeletedForUsers().contains(msg.getReceiverUsername());
            if (deletedByBoth) {
                purgeAttachmentIfPresent(msg);
                toDelete.add(msg);
            } else {
                toSave.add(msg);
            }
        }

        if (!toSave.isEmpty()) {
            chatMessageRepository.saveAll(toSave);
        }
        if (!toDelete.isEmpty()) {
            chatMessageRepository.deleteAll(toDelete);
        }

        chatStreamRegistry.sendToUser(currentUsername, "CHAT_CLEARED", Map.of(
                "conversationId", conversationId,
                "peerUsername", peerUser.getUsername()
        ));
        return clearedCount;
    }

    private boolean isDeletedForUser(ChatMessage msg, String username) {
        return msg.getDeletedForUsers() != null && msg.getDeletedForUsers().contains(username);
    }

    private void purgeAttachmentIfPresent(ChatMessage msg) {
        if (msg.getAttachmentId() != null && !msg.getAttachmentId().isBlank()) {
            try {
                chatAttachmentRepository.deleteById(msg.getAttachmentId());
            } catch (Exception e) {
                log.warn("[CHAT] Could not delete attachment {}: {}", msg.getAttachmentId(), e.getMessage());
            }
        }
    }

    private User requireChatUser(String username) {
        User user = userRepository.findByUsername(username);
        if (user == null || resolvePrimaryChatRole(user) == null) {
            throw new SecurityException("Only Admin and Distributor accounts can access messaging");
        }
        return user;
    }

    private User requireAllowedPeer(User currentUser, String peerUsername) {
        User peer = userRepository.findByUsername(peerUsername);
        if (peer == null) {
            throw new IllegalArgumentException("Contact not found");
        }
        if (!canChat(currentUser, peer)) {
            throw new SecurityException("You are not authorized to message this user");
        }
        return peer;
    }

    private void markConversationReadInternal(String conversationId, String readerUsername, String senderUsername) {
        List<ChatMessage> unread = chatMessageRepository
                .findByConversationIdAndReceiverUsernameAndIsReadFalse(conversationId, readerUsername);
        if (unread == null || unread.isEmpty()) return;

        for (ChatMessage msg : unread) {
            msg.setRead(true);
        }
        chatMessageRepository.saveAll(unread);

        chatStreamRegistry.sendToUser(senderUsername, "READ_RECEIPT", Map.of(
                "conversationId", conversationId,
                "readerUsername", readerUsername,
                "timestamp", System.currentTimeMillis()
        ));
    }

    private String summarizeLastMessage(ChatMessage msg) {
        if (msg.isDeletedForEveryone()) {
            return "This message was deleted";
        }
        if ("IMAGE".equals(msg.getMessageType())) {
            return msg.getText() != null && !msg.getText().isBlank()
                    ? "Photo: " + msg.getText()
                    : "Photo";
        }
        if ("DOCUMENT".equals(msg.getMessageType())) {
            String docName = msg.getAttachmentName() != null ? msg.getAttachmentName() : "Document";
            return msg.getText() != null && !msg.getText().isBlank()
                    ? docName + " - " + msg.getText()
                    : docName;
        }
        return msg.getText() != null ? msg.getText() : "";
    }

    private boolean hasImageExtension(String fileName) {
        String lower = fileName.toLowerCase();
        return lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")
                || lower.endsWith(".gif") || lower.endsWith(".webp");
    }
}
