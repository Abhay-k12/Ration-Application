package com.rationApplication.RationApplication.repository;

import com.rationApplication.RationApplication.entity.ChatMessage;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ChatMessageRepository extends MongoRepository<ChatMessage, String> {

    List<ChatMessage> findByConversationIdOrderByCreatedAtAsc(String conversationId);

    List<ChatMessage> findBySenderUsernameOrReceiverUsernameOrderByCreatedAtDesc(String senderUsername, String receiverUsername);

    List<ChatMessage> findByConversationIdAndReceiverUsernameAndIsReadFalse(String conversationId, String receiverUsername);

    long countByReceiverUsernameAndIsReadFalse(String receiverUsername);
}
